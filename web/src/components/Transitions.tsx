import { useRef, type HTMLAttributes, type ReactNode } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";

export const settle = { duration: 0.3, ease: [0.25, 1, 0.5, 1] } as const;

// Keep the final values in the DOM. Only the first entry into the viewport moves.
export function Reveal({ as: Element = "section", ...props }: HTMLAttributes<HTMLElement> & {
  as?: "section" | "div" | "button";
  type?: "button";
}) {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -12px 0px" });
  return (
    <Element
      {...props}
      ref={(node: HTMLElement | null) => { ref.current = node; }}
      data-reveal={seen ? "shown" : "waiting"}
    />
  );
}

export function Indicator({ id }: { id: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      aria-hidden="true"
      className="dg-indicator"
      layoutId={reduced ? undefined : id}
      transition={settle}
    />
  );
}

export function Disclosure({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className="dg-disclosure overflow-hidden"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={reduced ? { duration: 0 } : settle}
        >
          <div className="pt-5">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
