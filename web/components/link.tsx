import { AnchorHTMLAttributes } from "react";

interface CustomLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  prefetch?: boolean;
}

export default function Link({ prefetch, ...props }: CustomLinkProps) {
  // We extract and ignore `prefetch` so it doesn't get passed to the underlying <a> tag,
  // which would cause a React hydration/DOM warning.
  return <a {...props} />;
}
