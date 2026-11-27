"use client";

import {
  cloneElement,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import { cn } from "cn";

function TooltipProvider({ delay = 100, ...props }: TooltipPrimitive.Provider.Props) {
  return <TooltipPrimitive.Provider data-slot="tooltip-provider" delay={delay} {...props} />;
}

/**
 * delay 只在 Provider 上生效，Root 不收这个参数；裸 Root 会落库默认 600ms（OPEN_DELAY），
 * 悬停一下就挪开等于永远等不到弹。这里自带 Provider 收成 100ms，全站裸用也是快弹。
 */
function Tooltip({ delay = 100, ...props }: TooltipPrimitive.Root.Props & { delay?: number }) {
  return (
    <TooltipPrimitive.Provider delay={delay}>
      <TooltipPrimitive.Root data-slot="tooltip" {...props} />
    </TooltipPrimitive.Provider>
  );
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

function TooltipContent({
  className,
  positionerClassName,
  anchor,
  side = "top",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  collisionPadding = 0,
  showArrow = true,
  children,
  ...props
}: TooltipPrimitive.Popup.Props & { showArrow?: boolean; positionerClassName?: string } & Pick<
    TooltipPrimitive.Positioner.Props,
    "align" | "alignOffset" | "anchor" | "collisionPadding" | "side" | "sideOffset"
  >) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        collisionPadding={collisionPadding}
        side={side}
        sideOffset={sideOffset}
        className={cn("isolate z-50", positionerClassName)}
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "z-50 inline-flex w-fit max-w-[280px] origin-(--transform-origin) items-center gap-1.5 rounded-lg border border-neutral-150 bg-white px-2.5 py-1.5 text-xs font-medium leading-5 text-[#404040] shadow-[0_4px_16px_rgba(0,0,0,0.08)] has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className,
          )}
          {...props}
        >
          {children}
          {showArrow ? (
            <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px] bg-white fill-white data-[side=bottom]:top-1 data-[side=inline-end]:top-1/2! data-[side=inline-end]:-left-1 data-[side=inline-end]:-translate-y-1/2 data-[side=inline-start]:top-1/2! data-[side=inline-start]:-right-1 data-[side=inline-start]:-translate-y-1/2 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
          ) : null}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}

function Tip({
  label,
  children,
  side = "top",
  sideOffset = 6,
  delay = 150,
  className,
}: {
  label?: string | null;
  children: ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  delay?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const blockedByNestedTrigger = useRef(false);
  const childProps = children.props as { "aria-label"?: string; disabled?: boolean };
  const disabled = Boolean(childProps.disabled);

  useEffect(() => {
    if (!label) return;
    const hide = () => setOpen(false);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    if (!disabled || !anchor) {
      return () => {
        window.removeEventListener("scroll", hide, true);
        window.removeEventListener("blur", hide);
      };
    }
    let timer = 0;
    const show = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setOpen(true), delay);
    };
    const onOut = (event: PointerEvent) => {
      window.clearTimeout(timer);
      if (!(event.relatedTarget instanceof Node) || !anchor.contains(event.relatedTarget)) hide();
    };
    anchor.addEventListener("pointerover", show);
    anchor.addEventListener("pointerout", onOut);
    window.addEventListener("mousedown", hide, true);
    return () => {
      window.clearTimeout(timer);
      anchor.removeEventListener("pointerover", show);
      anchor.removeEventListener("pointerout", onOut);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("mousedown", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, [anchor, delay, disabled, label]);

  if (label === undefined) return children;
  const ariaLabel = childProps["aria-label"] ?? label ?? undefined;
  const content = (
    <TooltipContent
      anchor={disabled ? anchor : undefined}
      side={side}
      sideOffset={sideOffset}
      collisionPadding={8}
      showArrow={false}
      positionerClassName="z-[100]"
      className={cn(
        "pointer-events-none max-w-xs origin-center border-0 px-2.5 py-1 text-xs font-normal leading-4 text-[#404040] shadow-[0_6px_22px_rgba(0,0,0,0.13)] duration-150",
        className,
      )}
      style={
        {
          display: label ? undefined : "none",
          "--tw-enter-translate-x": "0px",
          "--tw-enter-translate-y": "0px",
        } as CSSProperties
      }
    >
      {label}
    </TooltipContent>
  );
  if (disabled) {
    return (
      <Tooltip delay={delay} open={open} onOpenChange={setOpen}>
        {cloneElement(children as ReactElement<Record<string, unknown>>, { ref: setAnchor, "aria-label": ariaLabel })}
        {label ? content : null}
      </Tooltip>
    );
  }
  return (
    <Tooltip
      delay={delay}
      open={open}
      onOpenChange={(next, details) => {
        if (details.reason === "trigger-focus") return;
        if (!next || !label || !blockedByNestedTrigger.current) setOpen(next);
      }}
    >
      <TooltipTrigger
        render={children}
        aria-label={ariaLabel}
        onPointerOverCapture={(event: ReactPointerEvent<HTMLElement>) => {
          const trigger = (event.target as Element).closest('[data-slot="tooltip-trigger"]');
          blockedByNestedTrigger.current = Boolean(trigger && trigger !== event.currentTarget);
          if (blockedByNestedTrigger.current) setOpen(false);
        }}
      />
      {content}
    </Tooltip>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, Tip };
