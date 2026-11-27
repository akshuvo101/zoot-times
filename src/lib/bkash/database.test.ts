import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { checkoutDatabase, type CheckoutInput } from "./database";

type CapturedQuery = {
  statement: string;
  values: unknown[];
};

describe("checkout database JSONB parameters", () => {
  it("passes COD item JSON as a typed JSONB array in the function's argument order", async () => {
    const input: CheckoutInput = {
      items: [{ product_id: "00000000-0000-4000-8000-000000000001", quantity: 2 }],
      customerName: "Test Customer",
      customerEmail: null,
      customerPhone: "01712345678",
      shippingAddress: { address: "House 10", city: "Dhaka" },
      idempotencyKey: "00000000-0000-4000-8000-000000000002",
      quoteToken: "unused-test-token",
      paymentMethod: "cod",
    };
    const expectedItems = [{
      product_id: input.items[0].product_id,
      quantity: 2,
      expected_unit_price: "25.00",
    }];
    const capturedQueries: CapturedQuery[] = [];
    const fakeSql = Object.assign(
      async (strings: TemplateStringsArray, ...values: unknown[]) => {
        capturedQueries.push({ statement: strings.join(""), values });
        return [{
          result: {
            order_id: "00000000-0000-4000-8000-000000000003",
            order_number: "ZT-TEST-0000000001",
            amount: "50.00",
            currency: "BDT",
            status: "pending",
          },
        }];
      },
      { json: (value: unknown) => ({ type: "jsonb", value }) }
    ) as unknown as ReturnType<typeof postgres>;
    const globalSql = globalThis as typeof globalThis & {
      __zootCheckoutSql?: ReturnType<typeof postgres>;
    };
    const hadPreviousSql = Object.prototype.hasOwnProperty.call(globalSql, "__zootCheckoutSql");
    const previousSql = globalSql.__zootCheckoutSql;

    globalSql.__zootCheckoutSql = fakeSql;
    try {
      await checkoutDatabase.createCodOrder(input, expectedItems);
    } finally {
      if (hadPreviousSql) globalSql.__zootCheckoutSql = previousSql;
      else delete globalSql.__zootCheckoutSql;
    }

    const capturedQuery = capturedQueries[0];
    if (!capturedQuery) throw new Error("COD checkout query was not captured");
    expect(capturedQuery.statement).toContain("checkout_private.create_cod_checkout_order");
    expect(capturedQuery.values).toEqual([
      { type: "jsonb", value: input.items },
      input.customerName,
      input.customerEmail,
      input.customerPhone,
      { type: "jsonb", value: input.shippingAddress },
      input.idempotencyKey,
      { type: "jsonb", value: expectedItems },
      {
        type: "jsonb",
        value: {
          customer_name: input.customerName,
          customer_email: input.customerEmail,
          customer_phone: input.customerPhone,
          shipping_address: input.shippingAddress,
          items: input.items,
        },
      },
    ]);
  });
});
