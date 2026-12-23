/**
 * TACT の課題・お知らせの本文（先生が書いた HTML）を、書式を残したまま安全に表示する。
 * 許可した要素と属性だけを写し取り、スクリプトやイベントは持ち込まない。
 */
const TAGS = /^(p|br|div|span|a|b|strong|i|em|u|s|del|ins|sub|sup|font|small|mark|ul|ol|li|dl|dt|dd|h[1-6]|hr|pre|code|blockquote|img|table|caption|colgroup|col|thead|tbody|tfoot|tr|td|th)$/;
const DROP = /^(script|style|template|noscript|iframe|object|embed|form|input|button|textarea|select|svg|math|title|link|meta)$/;
/** 強調として使われるものだけ残す。書体や文字サイズは Word などから紛れ込むので揃える。 */
const STYLES = ["color", "background-color", "font-weight", "font-style", "text-decoration", "text-align"];
const URLS = /https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+/g;

const safeUrl = (value: string | null, pattern: RegExp): string | undefined => {
    try {
        const url = new URL(value || "", location.href);
        return value && pattern.test(url.protocol) ? url.href : undefined;
    } catch {
        return undefined;
    }
};

export function richText(html: string): DocumentFragment {
    const result = document.createDocumentFragment();
    copy(new DOMParser().parseFromString(html, "text/html").body, result, false);
    return result;
}

function copy(from: Node, to: Node, inLink: boolean): void {
    for (const node of Array.from(from.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE) {
            to.appendChild(inLink ? document.createTextNode(node.textContent || "") : linkify(node.textContent || ""));
            continue;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const source = node as HTMLElement;
        const tag = source.tagName.toLowerCase();
        if (DROP.test(tag)) continue;
        if (!TAGS.test(tag)) {
            copy(source, to, inLink);
            continue;
        }
        const element = document.createElement(tag);
        for (const name of STYLES) {
            const value = source.style.getPropertyValue(name);
            if (value && !/url\(/i.test(value)) element.style.setProperty(name, value);
        }
        if (tag === "font" && source.getAttribute("color")) element.style.color = source.getAttribute("color")!;
        for (const name of ["colspan", "rowspan", "start"]) {
            const value = source.getAttribute(name);
            if (value && /^\d{1,4}$/.test(value)) element.setAttribute(name, value);
        }
        if (tag === "a") {
            const href = safeUrl(source.getAttribute("href"), /^(https?|mailto):$/);
            if (href) setLink(element as HTMLAnchorElement, href);
        }
        if (tag === "img") {
            const src = safeUrl(source.getAttribute("src"), /^https?:$/);
            if (!src) continue;
            (element as HTMLImageElement).src = src;
            (element as HTMLImageElement).alt = source.getAttribute("alt") || "";
        }
        copy(source, element, inLink || tag === "a");
        to.appendChild(element);
    }
}

function setLink(link: HTMLAnchorElement, href: string): void {
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
}

function linkify(text: string): DocumentFragment {
    const result = document.createDocumentFragment();
    let last = 0;
    for (let match = URLS.exec(text); match; match = URLS.exec(text)) {
        // 文末の句読点や、開きの無い閉じかっこは URL に含めない。
        let url = match[0].replace(/[.,;:!?'*]+$/, "");
        while (/[)\]]$/.test(url) && url.split(/[)\]]/).length > url.split(/[([]/).length) url = url.slice(0, -1);
        result.append(text.slice(last, match.index));
        const link = document.createElement("a");
        setLink(link, url);
        link.textContent = url;
        result.append(link);
        last = match.index + url.length;
        URLS.lastIndex = last;
    }
    result.append(text.slice(last));
    return result;
}
