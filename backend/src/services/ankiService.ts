/**
 * Service for exporting study flashcards into Anki-compatible CSV / TSV formats.
 * Adheres to Anki 2.1.54+ / Anki 23 / Anki 24 official text import specifications and RFC 4180:
 * - UTF-8 BOM (\uFEFF) for seamless Cyrillic recognition in Anki Desktop, AnkiDroid, AnkiMobile, and Excel
 * - Commented metadata directives (#separator, #html, #deck, #notetype, #tags column, #columns)
 *   so Anki auto-configures import and NEVER creates a fake card from the header row
 * - Night-mode-safe semantic HTML formatting (clickable <details> hints, explanations, citations)
 * - Automatic note deduplication and hierarchical Anki tag sanitization
 */

export interface AnkiFlashcardItem {
  id?: number | string;
  front: string;
  back: string;
  explanation?: string;
  hint?: string;
  sourceQuote?: string;
  cardType?: string;
  cardTypeLabel?: string;
  difficulty?: string;
  topic?: string;
  tags?: string[] | string;
}

export interface AnkiCsvExportOptions {
  delimiter?: ";" | "\t";
  includeDirectives?: boolean;
  includeHeaderRow?: boolean;
  includeHints?: boolean;
  includeExplanations?: boolean;
  richHtml?: boolean;
  deckName?: string;
  courseTitle?: string;
  courseId?: string;
  defaultTags?: string[];
}

const UKR_TRANSLIT_MAP: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ye", ж: "zh", з: "z",
  и: "y", і: "i", ї: "yi", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch",
  ь: "", ю: "yu", я: "ya",
};

export class AnkiService {
  /**
   * UTF-8 Byte Order Mark (BOM).
   * Essential for Microsoft Excel and Anki on Windows/macOS to properly recognize UTF-8 Cyrillic characters.
   */
  public static readonly UTF8_BOM = "\uFEFF";

  /**
   * Escapes HTML entities in card text while preserving safe formatting.
   */
  public static escapeHtml(text: string): string {
    if (!text) return "";
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  /**
   * Sanitizes and formats plain text for an individual Anki card face (front or back).
   * Replaces internal newlines with <br> for optimal multi-line display in Anki mobile & desktop.
   */
  public static formatCardContent(raw: string): string {
    if (!raw) return "";
    const trimmed = raw.trim();
    const escaped = this.escapeHtml(trimmed);
    return escaped.replace(/\r\n|\n|\r/g, "<br>");
  }

  /**
   * Formats the Front face with optional type/topic context and a native clickable <details> hint
   * that works out-of-the-box in Anki Desktop, AnkiDroid, and AnkiMobile (both Light & Night modes).
   */
  public static formatRichFront(
    card: AnkiFlashcardItem,
    includeHints: boolean = true
  ): string {
    const parts: string[] = [];

    if (card.cardTypeLabel || card.topic) {
      const metaBadges = [card.cardTypeLabel, card.topic].filter(Boolean).map((s) => this.escapeHtml(String(s).trim()));
      if (metaBadges.length > 0) {
        parts.push(`<small><i>${metaBadges.join(" · ")}</i></small>`);
      }
    }

    parts.push(`<b>${this.formatCardContent(card.front)}</b>`);

    if (includeHints && card.hint && card.hint.trim()) {
      parts.push(
        `<br><details><summary><small>💡 Підказка</small></summary><small>${this.formatCardContent(card.hint)}</small></details>`
      );
    }

    return parts.join("<br>");
  }

  /**
   * Formats the Back face with theme-neutral semantic HTML (answer + explanation + VNTU source).
   */
  public static formatRichBack(
    card: AnkiFlashcardItem,
    includeExplanations: boolean = true
  ): string {
    const parts: string[] = [this.formatCardContent(card.back)];

    if (includeExplanations) {
      const cleanExp = card.explanation?.trim();
      if (cleanExp && cleanExp !== card.back.trim()) {
        parts.push(`<hr>📚 <b>Пояснення:</b> ${this.formatCardContent(cleanExp)}`);
      }
      const cleanSrc = card.sourceQuote?.trim();
      if (cleanSrc) {
        parts.push(`<small>📖 <i>Джерело: ${this.formatCardContent(cleanSrc)}</i></small>`);
      }
    }

    return parts.join("<br>");
  }

  /**
   * Sanitizes a single tag token for Anki (allows Cyrillic, Latin, digits, underscores, hyphens, and :: hierarchy).
   */
  public static sanitizeTagToken(rawTag: string): string {
    return rawTag
      .trim()
      .replace(/[«»"'`()[\]{},;!?/\\]+/g, "")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  /**
   * Formats tags for Anki. In Anki, tags in the tags column are space-separated strings.
   * Internal spaces within tag names are converted to underscores.
   */
  public static formatTags(tagsInput?: string[] | string, extraTags?: string[]): string {
    const collected: string[] = [];

    if (Array.isArray(tagsInput)) {
      collected.push(...tagsInput);
    } else if (typeof tagsInput === "string" && tagsInput.trim()) {
      collected.push(...tagsInput.split(/[,\s]+/));
    }

    if (Array.isArray(extraTags)) {
      collected.push(...extraTags);
    }

    const sanitized = collected
      .map((t) => this.sanitizeTagToken(t))
      .filter((t) => t.length > 0);

    const uniqueTags = Array.from(new Set(sanitized));
    return uniqueTags.join(" ");
  }

  /**
   * Escapes a field for CSV/TSV according to RFC 4180.
   * For Tab-separated files, internal tabs are replaced with spaces when unquoted, or RFC-quoted if needed.
   */
  public static escapeCsvField(field: string, delimiter: string = ";"): string {
    if (delimiter === "\t") {
      // Anki TSV works cleanest when tabs and raw newlines are normalized
      const normalized = field.replace(/\t/g, "    ").replace(/\r?\n/g, "<br>");
      if (normalized.includes('"')) {
        return `"${normalized.replace(/"/g, '""')}"`;
      }
      return normalized;
    }

    const mustQuote =
      field.includes(delimiter) ||
      field.includes('"') ||
      field.includes("\n") ||
      field.includes("\r");

    if (mustQuote) {
      return `"${field.replace(/"/g, '""')}"`;
    }
    return field;
  }

  /**
   * Deduplicates cards by normalized front prompt so repeated SM-2 session retries
   * never create duplicate notes in Anki.
   */
  public static deduplicateCards(cards: AnkiFlashcardItem[]): AnkiFlashcardItem[] {
    const seen = new Set<string>();
    const unique: AnkiFlashcardItem[] = [];

    for (const c of cards) {
      if (!c || typeof c.front !== "string" || !c.front.trim() || typeof c.back !== "string" || !c.back.trim()) {
        continue;
      }
      const key = c.front.trim().toLowerCase().replace(/\s+/g, " ");
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(c);
    }

    return unique;
  }

  /**
   * Converts an array of flashcards into an Anki-compatible CSV / TSV string with UTF-8 BOM.
   *
   * Resulting header structure (Anki 2.1.54+ / Anki 23 / Anki 24 standard):
   * #separator:Semicolon
   * #html:true
   * #deck:StudyFlow ВНТУ::Назва дисципліни
   * #notetype:Basic
   * #tags column:3
   * #columns:Лицьова сторона;Зворотна сторона;Теги
   */
  public static exportToAnkiCsv(
    cards: AnkiFlashcardItem[],
    options: AnkiCsvExportOptions = {}
  ): string {
    const delimiter = options.delimiter || ";";
    const includeDirectives = options.includeDirectives !== false;
    const includeHeaderRow = options.includeHeaderRow !== false;
    const includeHints = options.includeHints !== false;
    const includeExplanations = options.includeExplanations !== false;
    const useRichHtml = Boolean(options.richHtml);

    // Clone defaultTags to prevent mutating caller arrays!
    const baseTags = [...(options.defaultTags || ["StudyFlow", "ВНТУ"])];
    if (options.courseId) {
      baseTags.push(options.courseId);
    }

    const cleanDeckTitle = (options.deckName || options.courseTitle || "").replace(/[\r\n;#]+/g, " ").trim();
    const deduplicated = this.deduplicateCards(cards);
    const lines: string[] = [];

    // 1. Anki File Header Directives (100% zero-click auto-configuration on import)
    if (includeDirectives) {
      const separatorName = delimiter === "\t" ? "tab" : "Semicolon";
      lines.push(`#separator:${separatorName}`);
      lines.push("#html:true");
      if (cleanDeckTitle) {
        const fullDeck = cleanDeckTitle.startsWith("StudyFlow")
          ? cleanDeckTitle
          : `StudyFlow ВНТУ::${cleanDeckTitle}`;
        lines.push(`#deck:${fullDeck}`);
      }
      lines.push("#notetype:Basic");
      lines.push("#tags column:3");
    }

    // 2. Column Descriptor Directive (#columns:... avoids importing the header row as a fake card #1!)
    if (includeHeaderRow) {
      const cols = ["Лицьова сторона", "Зворотна сторона", "Теги"].join(delimiter);
      lines.push(includeDirectives ? `#columns:${cols}` : cols);
    }

    // 3. Card Rows
    for (const card of deduplicated) {
      const hasStructuredFields = Boolean(card.explanation || card.hint || card.sourceQuote || card.cardTypeLabel);
      const frontContent =
        useRichHtml || hasStructuredFields
          ? this.formatRichFront(card, includeHints)
          : this.formatCardContent(card.front);
      const backContent =
        useRichHtml || hasStructuredFields
          ? this.formatRichBack(card, includeExplanations)
          : this.formatCardContent(card.back);

      const cardSpecificTags: string[] = [];
      if (card.topic) {
        cardSpecificTags.push(card.topic);
      }
      if (card.cardType) {
        cardSpecificTags.push(`Тип::${card.cardType}`);
      }
      if (card.difficulty) {
        cardSpecificTags.push(card.difficulty);
      }

      const formattedTags = this.formatTags(card.tags, [...baseTags, ...cardSpecificTags]);

      const escapedFront = this.escapeCsvField(frontContent, delimiter);
      const escapedBack = this.escapeCsvField(backContent, delimiter);
      const escapedTags = this.escapeCsvField(formattedTags, delimiter);

      lines.push(`${escapedFront}${delimiter}${escapedBack}${delimiter}${escapedTags}`);
    }

    return `${this.UTF8_BOM}${lines.join("\r\n")}\r\n`;
  }

  /**
   * Generates a Buffer of the CSV/TSV with UTF-8 BOM for HTTP binary file streaming.
   */
  public static exportToAnkiCsvBuffer(
    cards: AnkiFlashcardItem[],
    options: AnkiCsvExportOptions = {}
  ): Buffer {
    const csvString = this.exportToAnkiCsv(cards, options);
    return Buffer.from(csvString, "utf-8");
  }

  /**
   * Transliterates Ukrainian/Cyrillic text into a pure ASCII filename slug
   * so Node.js HTTP headers never throw ERR_INVALID_CHAR.
   */
  public static toAsciiSlug(raw: string): string {
    const lower = (raw || "flashcards").toLowerCase();
    let out = "";
    for (const ch of lower) {
      if (Object.prototype.hasOwnProperty.call(UKR_TRANSLIT_MAP, ch)) {
        out += UKR_TRANSLIT_MAP[ch];
      } else if (/[a-z0-9_-]/.test(ch)) {
        out += ch;
      } else {
        out += "_";
      }
    }
    const collapsed = out.replace(/_+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);
    return collapsed || "vntu";
  }

  /**
   * Generates a clean, pure-ASCII safe filename for HTTP headers and Telegram Bot attachments.
   */
  public static getSafeFilename(courseOrTopicId: string, extension: "csv" | "txt" = "csv"): string {
    const slug = this.toAsciiSlug(courseOrTopicId);
    return `anki_cards_${slug}.${extension}`;
  }

  /**
   * Builds an RFC 5987 compliant Content-Disposition header value with both
   * an ASCII fallback filename and a readable UTF-8 filename* parameter.
   */
  public static buildContentDisposition(label: string, extension: "csv" | "txt" = "csv"): string {
    const asciiFilename = this.getSafeFilename(label, extension);
    const cleanUtf8Base = (label || "StudyFlow_VNTU")
      .replace(/[\\/:*?"<>|;\r\n]+/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 60);
    const utf8Filename = `StudyFlow_${cleanUtf8Base}_Anki.${extension}`;
    return `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(utf8Filename)}`;
  }
}
