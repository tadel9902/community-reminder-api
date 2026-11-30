import { z } from "zod";

export const safeAnnouncementUrl = z
  .string()
  .max(2048)
  .refine((value) => {
    if (
      /[\s\\]/.test(value) ||
      [...value].some((char) => char.charCodeAt(0) <= 31 || char.charCodeAt(0) === 127)
    )
      return false;
    if (value.startsWith("/") && !value.startsWith("//")) return true;
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "Chỉ dùng đường dẫn nội bộ hoặc liên kết HTTPS.");
const markSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bold") }).strict(),
  z.object({ type: z.literal("italic") }).strict(),
  z.object({ type: z.literal("underline") }).strict(),
  z
    .object({
      type: z.literal("link"),
      attrs: z
        .object({
          href: safeAnnouncementUrl,
          target: z.string().nullable().optional(),
          rel: z.string().nullable().optional(),
          class: z.string().nullable().optional(),
          title: z.string().nullable().optional(),
        })
        .strict(),
    })
    .strict(),
]);
export type AnnouncementNode = {
  type:
    | "doc"
    | "paragraph"
    | "heading"
    | "text"
    | "hardBreak"
    | "bulletList"
    | "orderedList"
    | "listItem"
    | "blockquote"
    | "horizontalRule"
    | "image";
  text?: string | undefined;
  attrs?:
    | {
        level?: number | undefined;
        start?: number | undefined;
        type?: string | null | undefined;
        assetId?: string | undefined;
        alt?: string | undefined;
        caption?: string | undefined;
      }
    | undefined;
  marks?: z.infer<typeof markSchema>[] | undefined;
  content?: AnnouncementNode[] | undefined;
};
const nodeSchema: z.ZodType<AnnouncementNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("doc"), content: z.array(nodeSchema).max(1000) }).strict(),
    z.object({ type: z.literal("paragraph"), content: z.array(nodeSchema).optional() }).strict(),
    z
      .object({
        type: z.literal("heading"),
        attrs: z.object({ level: z.number().int().min(1).max(6) }).strict(),
        content: z.array(nodeSchema).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("text"),
        text: z.string(),
        marks: z.array(markSchema).max(4).optional(),
      })
      .strict(),
    z.object({ type: z.literal("hardBreak") }).strict(),
    z.object({ type: z.literal("horizontalRule") }).strict(),
    z.object({ type: z.literal("bulletList"), content: z.array(nodeSchema) }).strict(),
    z
      .object({
        type: z.literal("orderedList"),
        attrs: z
          .object({
            start: z.number().int().min(1).max(10000),
            type: z.enum(["1", "a", "A", "i", "I"]).nullable().optional(),
          })
          .strict()
          .optional(),
        content: z.array(nodeSchema),
      })
      .strict(),
    z.object({ type: z.literal("listItem"), content: z.array(nodeSchema) }).strict(),
    z.object({ type: z.literal("blockquote"), content: z.array(nodeSchema) }).strict(),
    z
      .object({
        type: z.literal("image"),
        attrs: z
          .object({
            assetId: z.string().uuid(),
            alt: z.string().max(250),
            caption: z.string().max(500),
          })
          .strict(),
      })
      .strict(),
  ]),
);
export const documentSchema = z
  .unknown()
  .superRefine((value, ctx) => {
    try {
      if (new TextEncoder().encode(JSON.stringify(value)).length > 128 * 1024)
        ctx.addIssue({ code: "custom", message: "Nội dung vượt quá 128 KB." });
      let count = 0;
      const visit = (node: unknown, depth: number) => {
        if (++count > 2000 || depth > 12) throw new Error("Nội dung quá phức tạp.");
        if (node && typeof node === "object" && "content" in node && Array.isArray(node.content))
          for (const child of node.content) visit(child, depth + 1);
      };
      visit(value, 0);
    } catch {
      ctx.addIssue({ code: "custom", message: "Nội dung có cấu trúc quá phức tạp." });
    }
  })
  .pipe(nodeSchema)
  .superRefine((doc, ctx) => {
    let textLength = 0,
      images = 0;
    const allowed: Record<string, string[]> = {
      doc: [
        "paragraph",
        "heading",
        "bulletList",
        "orderedList",
        "blockquote",
        "horizontalRule",
        "image",
      ],
      paragraph: ["text", "hardBreak"],
      heading: ["text", "hardBreak"],
      bulletList: ["listItem"],
      orderedList: ["listItem"],
      listItem: [
        "paragraph",
        "heading",
        "bulletList",
        "orderedList",
        "blockquote",
        "image",
        "horizontalRule",
      ],
      blockquote: ["paragraph", "heading", "bulletList", "orderedList", "image", "horizontalRule"],
    };
    const visit = (node: AnnouncementNode) => {
      textLength += node.text?.length ?? 0;
      if (node.type === "image") images++;
      for (const child of node.content ?? []) {
        if (!allowed[node.type]?.includes(child.type))
          ctx.addIssue({ code: "custom", message: "Cấu trúc nội dung không hợp lệ." });
        visit(child);
      }
    };
    if (doc.type !== "doc") ctx.addIssue({ code: "custom", message: "Nội dung phải là tài liệu." });
    visit(doc);
    if (textLength > 20000 || images > 5)
      ctx.addIssue({ code: "custom", message: "Tối đa 20.000 ký tự và 5 ảnh." });
  });
export function documentAssets(doc: AnnouncementNode): string[] {
  return [
    ...new Set([
      ...(doc.type === "image" && doc.attrs?.assetId ? [doc.attrs.assetId] : []),
      ...(doc.content ?? []).flatMap(documentAssets),
    ]),
  ];
}
export function documentText(doc: AnnouncementNode): string {
  return (
    doc.text ??
    (doc.type === "hardBreak"
      ? "\n"
      : (doc.content ?? []).map(documentText).join(doc.type === "doc" ? "\n" : ""))
  );
}
