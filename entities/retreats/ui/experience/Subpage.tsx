// Page furniture from the Vietnam Experience sub-pages. Those pages, and the
// frame with back and onward links that wrapped them, moved to the marketing
// site on 1 December 2026; the header and the block stay because App pages
// (the unsubscribe page) still render them.

export function PageHeader({
  eyebrow,
  title,
  lead,
}: {
  eyebrow: string;
  title: string;
  lead: string;
}) {
  return (
    <header className="xp-article-head">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      <p className="xp-lead">{lead}</p>
    </header>
  );
}

export function Block({
  heading,
  children,
}: {
  heading: string;
  children: React.ReactNode;
}) {
  return (
    <section className="xp-block">
      <h2>{heading}</h2>
      <div className="xp-body">{children}</div>
    </section>
  );
}
