/**
 * Accessible word-level writing diff (WRITING_JOURNAL_V1 TASK-WJ-017).
 *
 * Removed words use the theme's danger colour plus a strike-through, additions
 * use the success colour and stronger weight, and unchanged words keep the
 * primary text colour. The containing text is selectable and exposes one
 * readable accessibility label that names every segment as unchanged, removed
 * or added, so meaning never depends on colour alone.
 */
import { useMemo } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { StyleSheet } from 'react-native';

import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import type { DiffSegment } from '../writing/types';
import { SelectableText } from './SelectableText';

export interface WritingDiffTextProps {
  segments: readonly DiffSegment[];
  /** Describes which version this diff represents to assistive technology. */
  accessibilityLabelPrefix?: string;
  style?: StyleProp<TextStyle>;
  testID?: string;
}

const ACCESSIBILITY_KIND: Record<DiffSegment['kind'], string> = {
  same: 'Unchanged',
  removed: 'Removed',
  added: 'Added',
};

/** Stable keys even when the same segment text appears more than once. */
function keyedSegments(segments: readonly DiffSegment[]): Array<{
  key: string;
  segment: DiffSegment;
}> {
  const occurrences = new Map<string, number>();
  return segments.map(segment => {
    const identity = `${segment.kind}:${segment.text}`;
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return { key: `${identity}:${occurrence}`, segment };
  });
}

/** A colour-independent spoken description of every diff segment. */
export function writingDiffAccessibilityLabel(
  segments: readonly DiffSegment[],
  prefix = 'Text changes',
): string {
  const details = segments
    .filter(segment => segment.text.trim() !== '')
    .map(segment => `${ACCESSIBILITY_KIND[segment.kind]}: ${segment.text}`)
    .join('. ');
  return details ? `${prefix}. ${details}.` : `${prefix}. No text.`;
}

export function createWritingDiffStyles(c: ThemeColors) {
  return StyleSheet.create({
    text: {
      color: c.textPrimary,
      fontSize: 15,
      lineHeight: 22,
    },
    same: {
      color: c.textPrimary,
    },
    removed: {
      color: c.danger,
      textDecorationLine: 'line-through',
      textDecorationStyle: 'solid',
    },
    added: {
      color: c.success,
      fontWeight: '700',
    },
  });
}

export function WritingDiffText({
  segments,
  accessibilityLabelPrefix = 'Text changes',
  style,
  testID,
}: WritingDiffTextProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingDiffStyles(colors), [colors]);
  const accessibilityLabel = useMemo(
    () => writingDiffAccessibilityLabel(segments, accessibilityLabelPrefix),
    [accessibilityLabelPrefix, segments],
  );
  const renderedSegments = useMemo(() => keyedSegments(segments), [segments]);

  return (
    <SelectableText
      accessibilityLabel={accessibilityLabel}
      style={[styles.text, style]}
      testID={testID}>
      {renderedSegments.map(({ key, segment }, index) => (
        <SelectableText
          key={key}
          style={styles[segment.kind]}
          testID={testID ? `${testID}-${segment.kind}-${index}` : undefined}>
          {`${index === 0 ? '' : ' '}${segment.text}`}
        </SelectableText>
      ))}
    </SelectableText>
  );
}
