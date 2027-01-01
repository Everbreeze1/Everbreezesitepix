import { useEffect, useRef, useState, type PointerEvent } from "react";
import { SIGNATURE_SIZE } from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const INK = "#111827";

/**
 * Sign with a finger, pen or mouse. Hands back the drawing as a PNG with a
 * clear background, sized by SIGNATURE_SIZE whatever the screen was.
 */
export function SignatureDialog({
  open,
  who,
  signed,
  onSign,
  onClear,
  onClose,
  onCloseAutoFocus,
}: {
  open: boolean;
  /** "Customer signature", as the spot in the document is labelled. */
  who: string;
  /** Somebody has signed here already. */
  signed: boolean;
  onSign: (png: string) => void;
  /** Take the existing signature off. */
  onClear: () => void;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    if (open) setDrawn(false);
  }, [open]);

  function at(e: PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * SIGNATURE_SIZE.width,
      y: ((e.clientY - box.top) / box.height) * SIGNATURE_SIZE.height,
    };
  }

  function stroke(to: { x: number; y: number }) {
    const ctx = canvasRef.current?.getContext("2d");
    const from = last.current;
    if (!ctx || !from) return;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    last.current = to;
  }

  function wipe() {
    canvasRef.current
      ?.getContext("2d")
      ?.clearRect(0, 0, SIGNATURE_SIZE.width, SIGNATURE_SIZE.height);
    setDrawn(false);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        className="max-w-xl"
        // A palm or a stray tap beside the box must not throw a signature away.
        onInteractOutside={(e) => e.preventDefault()}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{who}</DialogTitle>
          <DialogDescription>
            {signed
              ? "Sign again to replace the signature that is there."
              : "Sign in the box with your finger or mouse."}
          </DialogDescription>
        </DialogHeader>
        <div className="relative rounded-lg border border-gray-300 bg-white">
          <div className="pointer-events-none absolute inset-x-[6%] top-[78%] border-t border-gray-300" />
          <canvas
            ref={canvasRef}
            width={SIGNATURE_SIZE.width}
            height={SIGNATURE_SIZE.height}
            aria-label="Signature box"
            className="relative block w-full cursor-crosshair touch-none"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              last.current = at(e);
              // A dot on its own is part of plenty of signatures.
              stroke(last.current);
            }}
            onPointerMove={(e) => {
              if (!last.current) return;
              stroke(at(e));
              setDrawn(true);
            }}
            onPointerUp={() => (last.current = null)}
            onPointerCancel={() => (last.current = null)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={wipe} disabled={!drawn}>
            Start over
          </Button>
          {signed && (
            <Button variant="outline" onClick={onClear}>
              Remove signature
            </Button>
          )}
          <div className="flex-1" />
          <Button
            disabled={!drawn}
            onClick={() => canvasRef.current && onSign(canvasRef.current.toDataURL("image/png"))}
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
