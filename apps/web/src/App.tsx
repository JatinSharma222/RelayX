import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

export function App() {
  return (
    <TooltipProvider delayDuration={300}>
      <main className="grid h-full place-items-center">
        <div className="flex flex-col items-center gap-4">
          <h1 className="font-serif text-5xl">RelayX</h1>
          <Button>Get started</Button>
        </div>
      </main>
    </TooltipProvider>
  );
}
