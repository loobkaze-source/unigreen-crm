export function PageHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  // On a phone the title and its actions share the first row and the subtitle
  // takes the full width underneath: a single button is not worth a row of its
  // own on a small screen. That needs the three to be siblings, hence
  // `contents` on the title block below sm; from sm up it is a block again and
  // the header is the usual title-left, actions-right row (the title keeps at
  // least 12rem, so a wide group of actions wraps instead of crushing it). On
  // a phone a group too wide for the title's row drops below it and wraps.
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 sm:mb-6 sm:flex-nowrap">
      <div className="contents sm:block sm:min-w-48 sm:flex-1">
        <h1 className="min-w-[10rem] flex-1 break-words text-xl font-bold tracking-tight sm:min-w-0">
          {title}
        </h1>
        {subtitle ? (
          <p className="order-last basis-full break-words text-sm text-muted-foreground sm:mt-0.5">
            {subtitle}
          </p>
        ) : null}
      </div>
      {children ? (
        <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}
