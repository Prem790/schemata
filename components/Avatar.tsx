import Image from "next/image";
import { initials } from "./Logo";
import { cn } from "@/lib/utils";

/** A person's picture (from Google or GitHub), or their initials on the brand gradient. */
export function Avatar({
  name,
  email,
  image,
  size = 32,
  className,
}: {
  name: string | null;
  email: string;
  image: string | null;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 font-semibold tracking-wide text-white",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.34)) }}
      aria-hidden
    >
      {image ? (
        <Image unoptimized width={size} height={size} sizes={size+"px"} src={image} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
      ) : (
        initials(name || email)
      )}
    </span>
  );
}
