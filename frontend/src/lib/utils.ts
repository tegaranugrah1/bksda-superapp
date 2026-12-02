import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import DOMPurify from "dompurify"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const formatDate = (date: string | null | undefined, _format?: string) => {
  if (!date) return "-"
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!bytes || bytes <= 0) return "0 B"
  const k = 1024
  const dm = Math.max(0, decimals)
  const sizes = ["B", "KB", "MB", "GB", "TB"]
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1)
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`
}

const ALLOWED_HTML_TAGS = [
    "p", "br", "b", "i", "em", "strong", "u", "s", "a", "ul", "ol", "li",
    "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "code",
    "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td",
    "div", "span", "hr", "sub", "sup", "iframe",
];

const ALLOWED_HTML_ATTR = [
    "href", "target", "rel", "src", "alt", "title", "class", "style",
    "width", "height", "colspan", "rowspan",
    "allowfullscreen", "frameborder",
];

const YOUTUBE_EMBED_HOSTS = new Set([
    "youtube.com",
    "www.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
]);

function isSafeYoutubeEmbedSrc(rawSrc: string): boolean {
    try {
        const parsed = new URL(rawSrc);
        return (
            parsed.protocol === "https:" &&
            YOUTUBE_EMBED_HOSTS.has(parsed.hostname.toLowerCase()) &&
            /^\/embed\/[A-Za-z0-9_-]{6,20}$/.test(parsed.pathname)
        );
    } catch {
        return false;
    }
}

export function sanitizeHtml(html: string): string {
    if (!html) return "";
    const processedHtml = html.replace(/&nbsp;/g, " ");

    if (typeof window === "undefined") return "";

    const container = document.createElement("div");
    const fragment = DOMPurify.sanitize(processedHtml, {
        ALLOWED_TAGS: ALLOWED_HTML_TAGS,
        ALLOWED_ATTR: ALLOWED_HTML_ATTR,
        ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|\/(?!\/)|#)/i,
        ADD_ATTR: ["loading", "referrerpolicy"],
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
        KEEP_CONTENT: false,
        RETURN_DOM_FRAGMENT: true,
    });
    if (fragment) {
        container.replaceChildren(fragment);
    }

    container.querySelectorAll("iframe").forEach((iframe) => {
        const src = iframe.getAttribute("src") || "";

        if (!isSafeYoutubeEmbedSrc(src)) {
            iframe.remove();
            return;
        }

        iframe.setAttribute("loading", "lazy");
        iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    });

    container.querySelectorAll('a[target="_blank"]').forEach((link) => {
        link.setAttribute("rel", "noopener noreferrer");
    });

    return container.innerHTML;
}
