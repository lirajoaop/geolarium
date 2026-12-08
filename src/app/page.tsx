import countries from "@/data/countries.json";

// Placeholder until the lobby lands in phase 1.
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Geolarium</h1>
      <p className="text-zinc-500">
        Um jogo de geografia que lembra do que você não sabe. {countries.length} países, em breve.
      </p>
    </main>
  );
}
