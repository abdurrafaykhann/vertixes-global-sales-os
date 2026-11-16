import { notFound } from "next/navigation";
import { getConceptByToken } from "@/server/services/website-concept";

interface Section {
  title: string;
  purpose: string;
  contentSummary: string;
}

interface ColorPalette {
  primary: string;
  secondary: string;
  accent: string;
}

export default async function WebsiteConceptPreviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const concept = await getConceptByToken(token);
  if (!concept || concept.status !== "READY") notFound();

  const sections = (concept.sections as unknown as Section[] | null) ?? [];
  const palette = concept.colorPalette as unknown as ColorPalette | null;

  return (
    <div className="min-h-screen bg-background">
      <header
        className="px-6 py-16 text-center border-b border-border"
        style={palette ? { background: `linear-gradient(135deg, ${palette.primary}22, ${palette.accent}22)` } : undefined}
      >
        <p className="text-xs uppercase tracking-wide text-muted/70 mb-3">
          A website concept for {concept.company.name} — prepared by Vertixes Global
        </p>
        <h1 className="text-3xl md:text-4xl font-semibold max-w-3xl mx-auto">{concept.headline}</h1>
        <p className="mt-4 text-lg text-muted max-w-2xl mx-auto">{concept.subheadline}</p>
      </header>

      <main className="px-6 py-12 max-w-3xl mx-auto space-y-10">
        {concept.redesignPitch && (
          <section>
            <h2 className="text-sm font-semibold tracking-tight uppercase tracking-wide text-muted/70 mb-2">Why this concept</h2>
            <p className="text-base leading-relaxed">{concept.redesignPitch}</p>
          </section>
        )}

        {sections.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold tracking-tight uppercase tracking-wide text-muted/70 mb-4">Proposed pages & sections</h2>
            <div className="space-y-4">
              {sections.map((s, i) => (
                <div key={i} className="border border-border bg-surface-raised rounded-lg p-4">
                  <h3 className="font-medium">{s.title}</h3>
                  <p className="text-sm text-muted mt-1">{s.purpose}</p>
                  <p className="text-sm mt-2">{s.contentSummary}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {concept.styleDirection && (
          <section>
            <h2 className="text-sm font-semibold tracking-tight uppercase tracking-wide text-muted/70 mb-2">Design direction</h2>
            <p className="text-sm leading-relaxed">{concept.styleDirection}</p>
            {palette && (
              <div className="flex gap-3 mt-3">
                {[palette.primary, palette.secondary, palette.accent].map((c, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs text-muted">
                    <span className="inline-block w-5 h-5 rounded border border-border" style={{ background: c }} />
                    {c}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="text-center text-xs text-muted/60 py-8 border-t border-border">
        Prepared privately for {concept.company.name} by Vertixes Global. This is a concept for
        discussion, not a finished design.
      </footer>
    </div>
  );
}
