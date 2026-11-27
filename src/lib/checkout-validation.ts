export type CheckoutFormValues = {
  fullName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  instructions: string;
};

export type CheckoutFormErrors = Partial<Record<keyof CheckoutFormValues, string>>;

export { normalizeBangladeshPhone as normalizePhone } from "./bangladesh-phone";
import { normalizeBangladeshPhone } from "./bangladesh-phone";

export function validateCheckoutForm(values: CheckoutFormValues): CheckoutFormErrors {
  const errors: CheckoutFormErrors = {};
  const name = values.fullName.trim();
  const phone = normalizeBangladeshPhone(values.phone);
  const email = values.email.trim();
  const address = values.address.trim();
  const city = values.city.trim();

  if (name.length < 2 || name.length > 160) {
    errors.fullName = "Enter your full name.";
  }

  if (!phone) {
    errors.phone = "Enter a valid Bangladesh mobile number.";
  }

  if (email) {
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = "Enter a valid email address.";
    }
  }

  if (address.length < 5 || address.length > 500) {
    errors.address = "Enter the full delivery address.";
  }

  if (city.length < 2 || city.length > 100) {
    errors.city = "Enter your city or area.";
  }

  if (values.instructions.trim().length > 500) {
    errors.instructions = "Delivery instructions must be 500 characters or fewer.";
  }

  return errors;
}
