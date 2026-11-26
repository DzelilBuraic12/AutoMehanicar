/** Privremeni ekran dok se pravi pravi ekran. */
export function UIzradi({ naslov }: { naslov: string }) {
  return (
    <div>
      <h1>{naslov}</h1>
      <p style={{ color: "var(--labela)", fontSize: 15 }}>Ovaj ekran je u izradi.</p>
    </div>
  );
}
