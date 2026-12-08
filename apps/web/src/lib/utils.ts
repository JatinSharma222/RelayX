import { createCn } from "cn/config";

/**
 * clsx + tailwind-merge, taught the RelayX layout tokens from `index.css`
 * (`h-row`, `size-avatar`, `rounded-avatar`, `text-body`, …) so they override
 * the defaults they conflict with instead of piling up beside them.
 */
export const cn = createCn({
  extend: {
    theme: {
      spacing: [
        "topbar",
        "rail",
        "tile",
        "tile-gap",
        "sidebar",
        "panel",
        "pane-header",
        "row",
        "icon",
        "control",
        "safe-top",
        "safe-bottom",
        "avatar",
        "avatar-sm",
        "msg-gap",
        "reply-gap",
        "gutter",
      ],
      radius: ["tile", "row", "avatar", "composer", "chip"],
      text: ["body", "nav", "meta"],
    },
  },
});
