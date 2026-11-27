import postgres from "postgres";
import { z } from "zod";
import { CheckoutError } from "./errors";

const uuidSchema = z.string().uuid();
const amountSchema = z.string().regex(/^[0-9]{1,10}\.[0-9]{2}$/);

const createOrderResultSchema = z.object({
  payment_attempt_id: uuidSchema,
});

const codOrderResultSchema = z.object({
  order_id: uuidSchema,
  order_number: z.string().min(1).max(255),
  amount: amountSchema,
  currency: z.literal("BDT"),
  status: z.string().min(1).max(40),
});

const paymentStateSchema = z.object({
  payment_attempt_id: uuidSchema,
  order_id: uuidSchema,
  order_number: z.string().min(1).max(255),
  expected_amount: amountSchema,
  currency: z.literal("BDT"),
  status: z.enum(["pending", "succeeded", "failed", "cancelled", "expired"]),
  expires_at: z.string(),
  create_state: z.enum(["ready", "creating", "created", "uncertain", "failed"]),
  execute_state: z.enum(["ready", "executing", "uncertain", "completed", "closed"]),
  payment_id: z.string().max(200).nullable(),
  checkout_url: z.string().max(4096).nullable(),
  provider_expires_at: z.string().nullable(),
  callback_signatures: z.record(z.string(), z.string()),
  start_required: z.boolean(),
});

const lookupResultSchema = z.object({
  payment_attempt_id: uuidSchema,
  order_id: uuidSchema,
  order_number: z.string().min(1).max(255),
  expected_amount: amountSchema,
  currency: z.literal("BDT"),
  attempt_status: z.enum(["pending", "succeeded", "failed", "cancelled", "expired"]),
  payment_id: z.string().max(200).nullable(),
  transaction_id: z.string().max(200).nullable(),
  create_state: z.enum(["ready", "creating", "created", "uncertain", "failed"]),
  execute_state: z.enum(["ready", "executing", "uncertain", "completed", "closed"]),
  provider_expires_at: z.string().nullable(),
  callback_signatures: z.record(z.string(), z.string()),
});

const executionClaimSchema = z.object({
  claimed: z.boolean(),
  reason: z.string().optional(),
  attempt_status: z.string().optional(),
  execute_state: z.string().optional(),
});

const reconciliationRowSchema = z.object({
  payment_attempt_id: uuidSchema,
  order_id: uuidSchema,
  payment_id: z.string().min(1).max(200),
  expected_amount: amountSchema,
  currency: z.literal("BDT"),
  order_number: z.string().min(1).max(255),
  provider_expires_at: z.string(),
  execute_state: z.enum(["ready", "executing", "uncertain", "completed", "closed"]),
});

export type CheckoutInput = {
  items: Array<{ product_id: string; quantity: number }>;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  shippingAddress: Record<string, unknown>;
  idempotencyKey: string;
  quoteToken: string;
  paymentMethod?: "bkash" | "cod";
};

export type PaymentState = z.infer<typeof paymentStateSchema>;
export type BkashAttempt = z.infer<typeof lookupResultSchema>;
export type ReconciliationAttempt = z.infer<typeof reconciliationRowSchema>;

export interface CheckoutDatabase {
  consumeRateLimit(bucketHash: string, limit: number, windowSeconds: number): Promise<boolean>;
  createCheckout(input: CheckoutInput): Promise<string>;
  createCodOrder(input: CheckoutInput, expectedItems: Array<{ product_id: string; quantity: number; expected_unit_price: string }>): Promise<{ orderId: string; orderNumber: string; amount: string }>;
  startPaymentCreation(attemptId: string): Promise<PaymentState>;
  recordPaymentCreated(input: {
    attemptId: string;
    paymentId: string;
    checkoutUrl: string;
    callbackSignatures: Record<string, string>;
  }): Promise<void>;
  markCreateUncertain(attemptId: string): Promise<void>;
  failPaymentCreation(attemptId: string): Promise<void>;
  lookupPayment(paymentId: string): Promise<BkashAttempt | null>;
  claimPaymentExecution(attemptId: string, paymentId: string): Promise<boolean>;
  markExecutionUncertain(attemptId: string, paymentId: string): Promise<void>;
  settlePayment(input: {
    attemptId: string;
    paymentId: string;
    transactionId: string;
    amount: string;
    currency: string;
    invoice: string;
  }): Promise<void>;
  releaseVerifiedAttempt(
    attemptId: string,
    paymentId: string,
    terminalStatus: "failed" | "cancelled" | "expired"
  ): Promise<boolean>;
  claimReconciliation(batchSize: number): Promise<ReconciliationAttempt[]>;
  deferReconciliation(attemptId: string, paymentId: string): Promise<void>;
}

type SqlClient = ReturnType<typeof postgres>;
const globalSql = globalThis as typeof globalThis & { __zootCheckoutSql?: SqlClient };

function getSql() {
  if (globalSql.__zootCheckoutSql) return globalSql.__zootCheckoutSql;

  const connectionString = process.env.CHECKOUT_DATABASE_URL?.trim();
  if (!connectionString) throw new CheckoutError(503, "checkout_database_not_configured");

  let connectionUrl: URL;
  try {
    connectionUrl = new URL(connectionString);
  } catch {
    throw new CheckoutError(503, "checkout_database_not_configured");
  }

  const username = decodeURIComponent(connectionUrl.username).toLowerCase();
  if (
    !["postgres:", "postgresql:"].includes(connectionUrl.protocol) ||
    !username.includes("checkout") ||
    username.includes("service_role") ||
    username === "postgres" ||
    username.startsWith("postgres.")
  ) {
    throw new CheckoutError(503, "checkout_database_role_invalid");
  }

  globalSql.__zootCheckoutSql = postgres(connectionString, {
    max: 1,
    idle_timeout: 20,
    connect_timeout: 10,
    max_lifetime: 300,
    prepare: false,
    ssl: "require",
  });
  return globalSql.__zootCheckoutSql;
}

async function call<T>(query: (sql: SqlClient) => Promise<T>) {
  try {
    return await query(getSql());
  } catch (error) {
    if (error instanceof CheckoutError) throw error;
    const databaseError =
      error !== null && typeof error === "object"
        ? error as { name?: unknown; code?: unknown; message?: unknown }
        : {};
    console.error("[checkout] database error", {
      name: typeof databaseError.name === "string" ? databaseError.name : "UnknownError",
      code: typeof databaseError.code === "string" ? databaseError.code : "",
      message: typeof databaseError.message === "string" ? databaseError.message : "",
    });
    const code = typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
    if (code === "22023") throw new CheckoutError(400, "checkout_invalid_request");
    if (["P0001", "P0002", "23505", "23514", "40001"].includes(code)) {
      throw new CheckoutError(409, "checkout_unavailable");
    }
    throw new CheckoutError(503, "checkout_database_unavailable");
  }
}

function parseFunctionResult<T>(value: unknown, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new CheckoutError(503, "checkout_database_invalid_response");
  return parsed.data;
}

export const checkoutDatabase: CheckoutDatabase = {
  async consumeRateLimit(bucketHash, limit, windowSeconds) {
    return call(async (sql) => {
      const rows = await sql`
        select checkout_private.consume_checkout_rate_limit(
          ${bucketHash},
          ${limit},
          ${windowSeconds}
        ) as allowed
      `;
      return rows[0]?.allowed === true;
    });
  },

  async createCheckout(input) {
    return call(async (sql) => {
      const rows = await sql`
        select checkout_private.create_bkash_checkout_order(
          ${sql.json(input.items)},
          ${input.customerName},
          ${input.customerEmail},
          ${input.customerPhone},
          ${sql.json(input.shippingAddress)},
          ${input.idempotencyKey}::uuid
        ) as result
      `;
      return parseFunctionResult(rows[0]?.result, createOrderResultSchema).payment_attempt_id;
    });
  },

  async createCodOrder(input, expectedItems) {
    return call(async (sql) => {
      const payload = {
        customer_name: input.customerName,
        customer_email: input.customerEmail,
        customer_phone: input.customerPhone,
        shipping_address: input.shippingAddress,
        items: input.items,
      };
      const rows = await sql`
        select checkout_private.create_cod_checkout_order(
          ${sql.json(input.items)},
          ${input.customerName},
          ${input.customerEmail},
          ${input.customerPhone},
          ${sql.json(input.shippingAddress)},
          ${input.idempotencyKey}::uuid,
          ${sql.json(expectedItems)},
          ${sql.json(payload)}
        ) as result
      `;
      const result = parseFunctionResult(rows[0]?.result, codOrderResultSchema);
      return { orderId: result.order_id, orderNumber: result.order_number, amount: result.amount };
    });
  },

  async startPaymentCreation(attemptId) {
    return call(async (sql) => {
      const rows = await sql`
        select checkout_private.start_bkash_payment_creation(${attemptId}::uuid) as result
      `;
      return parseFunctionResult(rows[0]?.result, paymentStateSchema);
    });
  },

  async recordPaymentCreated(input) {
    return call(async (sql) => {
      await sql`
        select checkout_private.record_bkash_payment_created(
          ${input.attemptId}::uuid,
          ${input.paymentId},
          ${input.checkoutUrl},
          ${sql.json(input.callbackSignatures)}
        )
      `;
    });
  },

  async markCreateUncertain(attemptId) {
    return call(async (sql) => {
      await sql`
        select checkout_private.mark_bkash_payment_create_uncertain(${attemptId}::uuid)
      `;
    });
  },

  async failPaymentCreation(attemptId) {
    return call(async (sql) => {
      await sql`
        select checkout_private.fail_bkash_payment_creation(${attemptId}::uuid)
      `;
    });
  },

  async lookupPayment(paymentId) {
    return call(async (sql) => {
      const rows = await sql`
        select checkout_private.lookup_bkash_payment(${paymentId}) as result
      `;
      const result = rows[0]?.result;
      if (result === null || result === undefined) return null;
      return parseFunctionResult(result, lookupResultSchema);
    });
  },

  async claimPaymentExecution(attemptId, paymentId) {
    return call(async (sql) => {
      const rows = await sql`
        select checkout_private.claim_bkash_payment_execution(
          ${attemptId}::uuid,
          ${paymentId}
        ) as result
      `;
      return parseFunctionResult(rows[0]?.result, executionClaimSchema).claimed;
    });
  },

  async markExecutionUncertain(attemptId, paymentId) {
    return call(async (sql) => {
      await sql`
        select checkout_private.mark_bkash_payment_execution_uncertain(
          ${attemptId}::uuid,
          ${paymentId}
        )
      `;
    });
  },

  async settlePayment(input) {
    return call(async (sql) => {
      await sql`
        select checkout_private.settle_bkash_payment(
          ${input.attemptId}::uuid,
          ${input.paymentId},
          ${input.transactionId},
          ${input.amount},
          ${input.currency},
          ${input.invoice}
        )
      `;
    });
  },

  async releaseVerifiedAttempt(attemptId, paymentId, terminalStatus) {
    return call(async (sql) => {
      const rows = await sql`
        select checkout_private.release_verified_bkash_attempt(
          ${attemptId}::uuid,
          ${paymentId},
          ${terminalStatus}
        ) as released
      `;
      return rows[0]?.released === true;
    });
  },

  async claimReconciliation(batchSize) {
    return call(async (sql) => {
      const rows = await sql`
        select *
        from checkout_private.claim_bkash_attempts_for_reconciliation(${batchSize})
      `;
      return rows.map((row) => parseFunctionResult(row, reconciliationRowSchema));
    });
  },

  async deferReconciliation(attemptId, paymentId) {
    return call(async (sql) => {
      await sql`
        select checkout_private.defer_bkash_reconciliation(
          ${attemptId}::uuid,
          ${paymentId}
        )
      `;
    });
  },
};
