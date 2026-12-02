// Customer ordering page — re-uses the kiosk ordering component, which already
// detects a Supabase session and attaches a Bearer token to POST /api/orders.
// This path (/cliente/pedido) is in the customer-mode allow-list.
export { default } from "@/app/kiosco/page";
