import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import { DetailSheet, DetailSheetLabel } from './detail-sheet';

function Sheet({ open = true }: { open?: boolean }) {
  const [visible, setVisible] = useState(open);
  return (
    <DetailSheet visible={visible} title="Feeding plan" badge={<Text>New</Text>} onClose={() => setVisible(false)}>
      <DetailSheetLabel>Today</DetailSheetLabel>
      <Text>Body</Text>
    </DetailSheet>
  );
}

describe('DetailSheet', () => {
  it('shows its title, badge and content when open', async () => {
    await render(<Sheet />);
    expect(screen.getByRole('header', { name: 'Feeding plan' })).toBeTruthy();
    expect(screen.getByText('New')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Today' })).toBeTruthy();
    expect(screen.getByText('Body')).toBeTruthy();
  });

  it('shows nothing while closed', async () => {
    await render(<Sheet open={false} />);
    expect(screen.queryByText('Feeding plan')).toBeNull();
  });

  it('closes from the close button', async () => {
    await render(<Sheet />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Body')).toBeNull();
  });

  it('closes from a tap outside', async () => {
    await render(<Sheet />);
    await fireEvent.press(screen.getByLabelText('Dismiss Feeding plan'));
    expect(screen.queryByText('Body')).toBeNull();
  });
});
