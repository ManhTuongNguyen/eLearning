/**
 * Selectable-text baseline tests (TASK-WJ-000, Rule 2c).
 *
 * Every text block in the Writing Journal renders through
 * `components/SelectableText`, so these pin the contract the rest of the
 * feature relies on: text is selectable by default, props pass through
 * unchanged (so diff styling and test identifiers still work), and masked
 * content can still opt out.
 */
import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SelectableText } from '../src/components/SelectableText';

describe('SelectableText', () => {
  it('is selectable by default so every writing block is copyable', async () => {
    const view = await render(<SelectableText testID="probe">Hello journal</SelectableText>);

    expect(view.getByTestId('probe').props.selectable).toBe(true);
    expect(view.getByText('Hello journal').props.selectable).toBe(true);

    await view.unmount();
  });

  it('renders a plain React Native Text so layout is unchanged', async () => {
    const view = await render(<SelectableText testID="probe">Hello</SelectableText>);

    // The wrapper is a pass-through, not a custom host component.
    expect(view.getByTestId('probe').type).toBe('Text');

    await view.unmount();
  });

  it('forwards style, accessibility label and nested children', async () => {
    const view = await render(
      <SelectableText
        accessibilityLabel="Original sentence"
        style={{ fontSize: 18, color: '#123456' }}
        testID="probe">
        Hello <Text style={{ fontWeight: '700' }}>world</Text>
      </SelectableText>,
    );

    const probe = view.getByTestId('probe');
    expect(probe.props.accessibilityLabel).toBe('Original sentence');
    expect(probe.props.selectable).toBe(true);
    expect(view.getByText('world')).toBeTruthy();
    const style = Array.isArray(probe.props.style)
      ? Object.assign({}, ...probe.props.style.filter(Boolean))
      : probe.props.style;
    expect(style.fontSize).toBe(18);
    expect(style.color).toBe('#123456');

    await view.unmount();
  });

  it('can still be opted out for masked content', async () => {
    const view = await render(
      <SelectableText selectable={false} testID="probe">
        Masked
      </SelectableText>,
    );

    expect(view.getByTestId('probe').props.selectable).toBe(false);

    await view.unmount();
  });
});
