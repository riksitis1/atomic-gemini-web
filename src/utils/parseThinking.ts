export interface ParsedAssistantContent {
  thinking: string;
  isThinkingInProgress: boolean;
  answer: string;
}

/**
 * Splits optional `<think>...</think>` reasoning blocks (including unclosed blocks
 * during live streaming) from the main assistant answer.
 */
export function parseAssistantContent(raw: string): ParsedAssistantContent {
  const openTag = '<think>';
  const closeTag = '</think>';

  const openIdx = raw.indexOf(openTag);
  if (openIdx === -1) {
    return {
      thinking: '',
      isThinkingInProgress: false,
      answer: raw
    };
  }

  const afterOpen = raw.slice(openIdx + openTag.length);
  const closeIdx = afterOpen.indexOf(closeTag);

  if (closeIdx === -1) {
    return {
      thinking: afterOpen.trim(),
      isThinkingInProgress: true,
      answer: raw.slice(0, openIdx).trim()
    };
  }

  const thinking = afterOpen.slice(0, closeIdx).trim();
  const before = raw.slice(0, openIdx);
  const after = afterOpen.slice(closeIdx + closeTag.length);
  const answer = `${before}${after}`.trimStart();

  return {
    thinking,
    isThinkingInProgress: false,
    answer
  };
}
