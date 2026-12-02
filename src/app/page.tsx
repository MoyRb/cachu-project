import { redirect } from "next/navigation";

export default function Home() {
  const mode = process.env.NEXT_PUBLIC_APP_MODE ?? "customer";

  switch (mode) {
    case "kiosk":
      redirect("/kiosco");
    case "staff":
      redirect("/caja");
    case "driver":
      redirect("/driver/orders");
    default:
      redirect("/cliente");
  }
}
