import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export default async function CategoriasLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() { /* read-only in layout */ },
      },
    }
  );

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) redirect("/staff/login");

  const admin = getSupabaseAdmin();
  const { data: staffRecord } = await admin
    .from("staff_roles")
    .select("role, is_active")
    .eq("user_id", session.user.id)
    .single();

  if (!staffRecord?.is_active || staffRecord.role !== "ADMIN") {
    redirect("/staff/login");
  }

  return <>{children}</>;
}
