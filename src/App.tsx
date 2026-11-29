import { Globe2, MapPin, Plus } from 'lucide-react'

function App() {
  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#dfe6db]">
      <div className="absolute inset-0 grid place-items-center">
        <div className="flex flex-col items-center gap-3 text-[#617064]">
          <Globe2 className="h-16 w-16" strokeWidth={1.25} />
          <p className="text-sm font-medium">MyWorld mapa se připravuje</p>
        </div>
      </div>

      <header className="absolute left-3 right-3 top-3 flex items-center gap-2 md:left-5 md:right-auto md:top-5">
        <div className="flex h-12 items-center gap-2 rounded-2xl border border-white/70 bg-white/95 px-4 shadow-lg backdrop-blur">
          <MapPin className="h-5 w-5 text-emerald-700" />
          <span className="font-semibold tracking-tight">MyWorld</span>
        </div>
      </header>

      <button
        type="button"
        className="absolute bottom-[calc(env(safe-area-inset-bottom)+20px)] right-5 grid h-14 w-14 place-items-center rounded-full bg-emerald-700 text-white shadow-xl transition hover:bg-emerald-800 md:bottom-7"
        aria-label="Přidat místo"
      >
        <Plus className="h-7 w-7" />
      </button>
    </main>
  )
}

export default App
