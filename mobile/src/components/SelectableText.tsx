/**
 * Selectable-text baseline for the Writing Journal (TASK-WJ-000, Rule 2c).
 *
 * Every text block the learner reads — the prompt, the original entry,
 * corrected and rewritten sentences, diff text, issue explanations, notes and
 * the whole overall review — must be long-pressable and copyable. This is the
 * single wrapper the writing screens and components render through so
 * `selectable` cannot silently drift off one surface:
 *
 * - `selectable` defaults to `true`;
 * - every other React Native `Text` prop (style, testID, accessibility label,
 *   nested children, numberOfLines, ...) passes straight through;
 * - masked content can still opt out with `selectable={false}`.
 *
 * The wrapper is a thin pass-through on purpose: it renders a plain `Text`, so
 * it changes neither layout, text metrics nor scrolling, and the diff styling
 * composes with it unchanged.
 */
import { Text, type TextProps } from 'react-native';

/** Props mirror React Native `Text`; only the `selectable` default changes. */
export type SelectableTextProps = TextProps;

export function SelectableText({ selectable = true, ...rest }: SelectableTextProps) {
  return <Text selectable={selectable} {...rest} />;
}
