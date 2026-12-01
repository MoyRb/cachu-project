import { redirect } from 'next/navigation';

export default function DriverRoot() {
  redirect('/driver/orders');
}
