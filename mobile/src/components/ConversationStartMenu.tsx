/** Anchored Chat-header context menu for conversation actions. */
import { useMemo } from 'react';

import type { ContextMenuAnchor, ContextMenuItem } from './ContextMenu';
import { ContextMenu } from './ContextMenu';

export type ConversationStartOption = 'new' | 'mock' | 'custom';

export interface ConversationStartMenuProps {
  visible: boolean;
  anchor: ContextMenuAnchor | null;
  /** Mock/custom creation is local-only and hidden in server mode. */
  serverless: boolean;
  /** Custom sessions expose their editor as the first menu action. */
  editEnabled?: boolean;
  onClose: () => void;
  onSelect: (option: ConversationStartOption) => void;
  onEdit?: () => void;
}

export function ConversationStartMenu({
  visible,
  anchor,
  serverless,
  editEnabled = false,
  onClose,
  onSelect,
  onEdit,
}: ConversationStartMenuProps) {
  const items: readonly ContextMenuItem[] = useMemo(() => {
    const result: ContextMenuItem[] = [];

    result.push({
      key: 'new',
      label: 'New conversation',
      icon: 'chat',
      onPress: () => {
        onClose();
        onSelect('new');
      },
    });

    if (editEnabled && onEdit) {
      result.push({
        key: 'edit',
        label: 'Edit conversation',
        icon: 'edit',
        onPress: () => {
          onClose();
          onEdit();
        },
      });
    }

    if (serverless) {
      result.push(
        {
          key: 'mock',
          label: 'New mock conversation',
          icon: 'generate',
          onPress: () => {
            onClose();
            onSelect('mock');
          },
        },
        {
          key: 'custom',
          label: 'New custom conversation',
          icon: 'edit',
          onPress: () => {
            onClose();
            onSelect('custom');
          },
        },
      );
    }

    return result;
  }, [editEnabled, onEdit, onClose, onSelect, serverless]);

  return (
    <ContextMenu
      visible={visible}
      anchor={anchor}
      items={items}
      onCancel={onClose}
      testID="conversation-menu"
    />
  );
}
