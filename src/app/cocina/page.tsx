"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { TopBar } from "@/components/ui/TopBar";
import { useStaffSession } from "@/hooks/useStaffSession";
import type { StaffRole } from "@/hooks/useStaffSession";

type StationOption = {
  role: StaffRole;
  label: string;
  href: string;
  description: string;
};

const STATION_OPTIONS: StationOption[] = [
  {
    role: "PLANCHA",
    label: "Plancha",
    href: "/cocina/plancha",
    description: "Hamburguesas y plancha caliente.",
  },
  {
    role: "FREIDORA",
    label: "Freidora",
    href: "/cocina/freidora",
    description: "Papas, croquetas y frituras.",
  },
  {
    role: "EMPAQUETADO",
    label: "Empaquetado",
    href: "/cocina/empaquetado",
    description: "Armar pedidos y entregar.",
  },
];

function isHighlighted(stationRole: StaffRole, userRole: StaffRole | null): boolean {
  if (!userRole) return false;
  if (userRole === "ADMIN") return false;
  return userRole === stationRole;
}

export default function CocinaLandingPage() {
  const router = useRouter();
  const { isLoading, isAuthenticated, role, signOut } = useStaffSession();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/staff/login");
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading) {
    return (
      <main className="min-h-screen bg-transparent px-6 py-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
          <p className="text-center text-muted">Cargando sesión…</p>
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  const handleSignOut = async () => {
    await signOut();
    router.replace("/staff/login");
  };

  return (
    <main className="min-h-screen bg-transparent px-6 py-8">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
        <TopBar>
          <div className="flex w-full items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Cocina
              </p>
              <h1 className="text-3xl font-bold text-ink">
                Selecciona tu estación
              </h1>
            </div>
            <Button variant="secondary" onClick={handleSignOut}>
              Cerrar sesión
            </Button>
          </div>
        </TopBar>

        <section className="grid gap-6 md:grid-cols-4">
          {STATION_OPTIONS.map((option) => {
            const highlighted = isHighlighted(option.role, role);
            return (
              <Card
                key={option.role}
                className={`flex h-full flex-col${highlighted ? " ring-2 ring-primary" : ""}`}
              >
                <CardTitle className="text-2xl">{option.label}</CardTitle>
                <CardDescription className="mt-2 text-base">
                  {option.description}
                </CardDescription>
                <div className="mt-6 flex flex-1 items-end">
                  <Button
                    size="xl"
                    className="w-full"
                    onClick={() => router.push(option.href)}
                  >
                    Entrar a {option.label}
                  </Button>
                </div>
              </Card>
            );
          })}

          <Card
            className={`flex h-full flex-col${role === "CAJA" ? " ring-2 ring-primary" : ""}`}
          >
            <CardTitle className="text-2xl">Caja</CardTitle>
            <CardDescription className="mt-2 text-base">
              Cobrar pedidos y liberar a cocina
            </CardDescription>
            <div className="mt-6 flex flex-1 items-end">
              <Button
                size="xl"
                className="w-full"
                onClick={() => router.push("/caja")}
              >
                Entrar a Caja
              </Button>
            </div>
          </Card>
        </section>
      </div>
    </main>
  );
}
