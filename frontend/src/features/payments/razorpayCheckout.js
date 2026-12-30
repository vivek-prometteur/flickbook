// Razorpay Checkout (standard web integration): loads Razorpay's checkout.js once, from
// Razorpay, and opens it for a server-created order. No npm package: Razorpay serves the script.
const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

let loading = null;

/** Loads checkout.js once; a failed load can be tried again. @returns {Promise<Function>} */
export function loadCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.async = true;
      script.onload = () =>
        window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Checkout did not load'));
      script.onerror = () => {
        script.remove();
        reject(new Error('Checkout could not be loaded'));
      };
      document.head.appendChild(script);
    }).catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

/** Colours Checkout's button, but also its text and icons on white: so never the bright gold. */
function brandColor() {
  return getComputedStyle(document.documentElement).getPropertyValue('--brand-on-light').trim();
}

/**
 * Opens Checkout for a server-created order. Everything shown to the customer (amount, order)
 * comes from the server's response. No customer details are sent to Razorpay from here.
 * @param {object} params
 * @param {{ keyId: string, orderId: string, amountPaise: number, currency: string }} params.checkout
 * @param {string} params.description
 * @param {(response: { razorpay_order_id: string, razorpay_payment_id: string,
 *   razorpay_signature: string }) => void} params.onPaid Checkout says a payment went through;
 *   not proof, the server decides.
 * @param {() => void} params.onDismiss Closed without a successful payment.
 */
export async function openCheckout({ checkout, description, onPaid, onDismiss }) {
  const Razorpay = await loadCheckout();
  const instance = new Razorpay({
    key: checkout.keyId,
    order_id: checkout.orderId,
    amount: checkout.amountPaise,
    currency: checkout.currency,
    name: 'FlickBook',
    description,
    theme: { color: brandColor() },
    handler: onPaid,
    modal: { ondismiss: onDismiss, confirm_close: true },
  });
  instance.open();
}
