"use client";

/**
 * The shell behind the two screens a buyer meets before the product:
 * activation, and the first-run download.
 *
 * They deserve the care because of when they happen. Someone has paid,
 * downloaded several hundred megabytes and double-clicked an icon, and
 * these are the first things the application says. A bare form on a flat
 * background reads as a configuration step that went wrong; this should
 * read as the product opening.
 *
 * The background is three slow-moving radial washes in the brand colours
 * over near-black, plus a faint grid. No image, no library: an installer
 * carries whatever it ships forever, and this costs a few hundred bytes
 * of CSS. `prefers-reduced-motion` stops the movement, since a drifting
 * backdrop is exactly the kind of thing that makes some people ill.
 */

import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";

export function LocalScreen({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#121619] px-5 py-10 flex flex-col items-center justify-center">
      <Aurora />

      <div className="relative w-full max-w-[26rem] space-y-7">
        <div className="flex justify-center">
          <Logo size="md" forceDark />
        </div>

        <div
          className="rounded-3xl border border-white/[0.08] bg-white/[0.035] backdrop-blur-xl
                     shadow-[0_24px_70px_-20px_rgba(0,0,0,0.9)]
                     ring-1 ring-inset ring-white/[0.04]"
        >
          {children}
        </div>

        {footer && (
          <div className="text-center text-[11px] leading-relaxed text-white/35">{footer}</div>
        )}
      </div>
    </div>
  );
}

/** The backdrop. Pure CSS, and still when the system asks for stillness. */
function Aurora() {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="aurora-blob aurora-1" />
        <div className="aurora-blob aurora-2" />
        <div className="aurora-blob aurora-3" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,#121619_92%)]" />
        <div className="absolute inset-0 opacity-[0.025] bg-[linear-gradient(to_right,#fff_1px,transparent_1px),linear-gradient(to_bottom,#fff_1px,transparent_1px)] bg-[size:56px_56px]" />
      </div>

      <style jsx global>{`
        .aurora-blob {
          position: absolute;
          border-radius: 9999px;
          filter: blur(90px);
          opacity: 0.62;
          will-change: transform;
        }
        .aurora-1 {
          width: 32rem; height: 32rem; top: -10rem; left: -8rem;
          background: hsl(197 77% 74% / 0.13);
          animation: aurora-drift-a 26s ease-in-out infinite;
        }
        .aurora-2 {
          width: 26rem; height: 26rem; bottom: -8rem; right: -6rem;
          background: hsl(206 14% 40% / 0.18);
          animation: aurora-drift-b 32s ease-in-out infinite;
        }
        .aurora-3 {
          width: 22rem; height: 22rem; top: 35%; left: 45%;
          background: hsl(197 60% 60% / 0.07);
          animation: aurora-drift-c 38s ease-in-out infinite;
        }
        @keyframes aurora-drift-a {
          0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
          50%      { transform: translate3d(5rem, 3rem, 0) scale(1.12); }
        }
        @keyframes aurora-drift-b {
          0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
          50%      { transform: translate3d(-4rem, -3rem, 0) scale(1.08); }
        }
        @keyframes aurora-drift-c {
          0%, 100% { transform: translate3d(-50%, -50%, 0) scale(1); }
          50%      { transform: translate3d(-58%, -42%, 0) scale(1.15); }
        }
        @media (prefers-reduced-motion: reduce) {
          .aurora-blob { animation: none !important; }
        }
      `}</style>
    </>
  );
}

/** The icon, title and sentence every one of these screens opens with. */
export function LocalHeader({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="px-7 pt-8 pb-6 text-center">
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl
                      bg-gradient-to-br from-white/[0.12] to-white/[0.03]
                      border border-white/10 text-[#8ad3f0]
                      shadow-[0_8px_24px_-8px_rgba(138,211,240,0.3)]">
        {icon}
      </div>
      <h1 className="text-[1.35rem] font-semibold tracking-tight text-white">{title}</h1>
      {children && (
        <p className="mt-2.5 text-[0.8rem] leading-relaxed text-white/50">{children}</p>
      )}
    </div>
  );
}
