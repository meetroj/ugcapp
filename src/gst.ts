// GST is charged on top of a wallet top-up. The rate comes from the server
// (gst_percent); 0 / missing shows nothing, so we never quote a tax it won't charge.
export function gstNote(amount: number, percent?: number): string {
  const base = Number(amount) || 0;
  const rate = Number(percent) || 0;
  if (base <= 0 || rate <= 0) return '';
  const gst = Math.round(base * rate) / 100;
  const total = Math.round((base + gst) * 100) / 100;
  const money = (v: number) => `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  return `+ ${rate}% GST ${money(gst)}. You pay ${money(total)}.`;
}
