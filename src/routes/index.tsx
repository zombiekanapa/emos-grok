import { createFileRoute } from "@tanstack/react-router";
import { EmosApp } from "@/components/emos-app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <EmosApp />;
}
