import type { SVGProps } from "react";

export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <rect
        x="2"
        y="3"
        width="20"
        height="18"
        rx="4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="M8 4v16M12 9h6M12 13h4" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
