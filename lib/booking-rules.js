// The server always calculates the final amount from trusted inventory.
export const cancellationMinutes = role => role==="admin" ? 30 : role==="user" ? 60 : Infinity;
export const canCheckIn = delta => delta <= 30*60000 && delta >= -30*60000;
export const discounted = (subtotal, percent) => Math.round(subtotal*(100-percent)/100);
export const saleCutoffMs = 10 * 60000;
