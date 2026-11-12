/**
 * Service for exporting study flashcards into Anki-compatible CSV format.
 * Adheres to Anki's official file import specifications and RFC 4180 CSV standard.
 * Includes UTF-8 BOM, semicolon delimiter, Anki metadata directives, and HTML entity escaping.
 */

export interface AnkiFlashcardItem {
  id?: number | string;
  front: string;
  back: string;
  topic?: string;
  tags?: string[] | string;
}

export interface AnkiCsvExportOptions {
  delimiter?: ";" | "\t";
  includeDirectives?: boolean;
  includeHeaderRow?: boolean;
  courseTitle?: string;
  courseId?: string;
  defaultTags?: string[];
}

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
   * Sanitizes and formats text for an individual Anki card face (front or back).
   * Replaces internal newlines with <br> for optimal multi-line display in Anki mobile & desktop,
   * while properly escaping quotes and HTML entities.
   */
  public static formatCardContent(raw: string): string {
    if (!raw) return "";
    const trimmed = raw.trim();
    // Escape &, <, > for safe HTML representation in Anki
    const escaped = this.escapeHtml(trimmed);
    // Convert newlines to HTML breaks for multi-line Anki card formatting
    return escaped.replace(/\r\n|\n|\r/g, "<br>");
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
      .map((t) => t.trim().replace(/\s+/g, "_").replace(/;/g, ""))
      .filter((t) => t.length > 0);

    // Remove duplicates while preserving order
    const uniqueTags = Array.from(new Set(sanitized));
    return uniqueTags.join(" ");
  }

  /**
   * Escapes a field for CSV according to RFC 4180:
   * If the field contains delimiter (;), double quotes ("), or newlines,
   * wrap the field in double quotes and double any existing internal quotes.
   */
  public static escapeCsvField(field: string, delimiter: string = ";"): string {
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
   * Converts an array of flashcards into an Anki-compatible CSV string with UTF-8 BOM.
   *
   * Resulting CSV structure:
   * #separator:Semicolon
   * #html:true
   * #tags column:3
   * Лицьова сторона;Зворотна сторона;Теги
   * <Front 1>;<Back 1>;<Tags 1>
   * ...
   */
  public static exportToAnkiCsv(
    cards: AnkiFlashcardItem[],
    options: AnkiCsvExportOptions = {}
  ): string {
    const delimiter = options.delimiter || ";";
    const includeDirectives = options.includeDirectives !== false; // default true
    const includeHeaderRow = options.includeHeaderRow !== false;   // default true

    const baseTags = options.defaultTags || ["StudyFlow", "ВНТУ"];
    if (options.courseId) {
      baseTags.push(options.courseId.replace(/\s+/g, "_"));
    }

    const lines: string[] = [];

    // 1. Anki File Header Directives (enables 100% automatic configuration on import)
    if (includeDirectives) {
      const separatorName = delimiter === "\t" ? "tab" : "Semicolon";
      lines.push(`#separator:${separatorName}`);
      lines.push("#html:true");
      lines.push("#tags column:3");
    }

    // 2. Standard Ukrainian Column Header Row
    if (includeHeaderRow) {
      lines.push(["Лицьова сторона", "Зворотна сторона", "Теги"].join(delimiter));
    }

    // 3. Card Rows
    for (const card of cards) {
      const frontContent = this.formatCardContent(card.front);
      const backContent = this.formatCardContent(card.back);

      const cardSpecificTags: string[] = [];
      if (card.topic) {
        cardSpecificTags.push(card.topic);
      }

      const formattedTags = this.formatTags(card.tags, [...baseTags, ...cardSpecificTags]);

      const escapedFront = this.escapeCsvField(frontContent, delimiter);
      const escapedBack = this.escapeCsvField(backContent, delimiter);
      const escapedTags = this.escapeCsvField(formattedTags, delimiter);

      lines.push(`${escapedFront}${delimiter}${escapedBack}${delimiter}${escapedTags}`);
    }

    // Prepend UTF-8 BOM and join with CRLF (Windows / Excel standard)
    return `${this.UTF8_BOM}${lines.join("\r\n")}\r\n`;
  }

  /**
   * Generates a Buffer of the CSV with UTF-8 BOM for HTTP binary file streaming.
   */
  public static exportToAnkiCsvBuffer(
    cards: AnkiFlashcardItem[],
    options: AnkiCsvExportOptions = {}
  ): Buffer {
    const csvString = this.exportToAnkiCsv(cards, options);
    return Buffer.from(csvString, "utf-8");
  }

  /**
   * Generates a clean, safe filename for the downloaded CSV file.
   */
  public static getSafeFilename(courseOrTopicId: string): string {
    const sanitized = (courseOrTopicId || "flashcards")
      .toLowerCase()
      .replace(/[^a-z0-9_\-\u0400-\u04FF]+/gi, "_")
      .replace(/^_+|_+$/g, "");
    return `anki_cards_${sanitized || "vntu"}.csv`;
  }
}
