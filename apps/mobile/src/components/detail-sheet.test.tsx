import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { DetailSheet, DetailSheetLabel } from './detail-sheet';

function renderSheet(visible: boolean, onClose = jest.fn()) {
  return render(
    <DetailSheet visible={visible} title="Feeding plan" badge={<Text>New</Text>} onClose={onClose}>
      <DetailSheetLabel>Today</DetailSheetLabel>
      <Text>Body</Text>
    </DetailSheet>,
  );
}

describe('DetailSheet', () => {
  it('shows its title, badge and content when open', async () => {
    await renderSheet(true);
    expect(screen.getByRole('header', { name: 'Feeding plan' })).toBeTruthy();
    expect(screen.getByText('New')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Today' })).toBeTruthy();
    expect(screen.getByText('Body')).toBeTruthy();
  });

  it('shows nothing while closed', async () => {
    await renderSheet(false);
    expect(screen.queryByText('Feeding plan')).toBeNull();
  });

  it('closes from the close button or a tap outside', async () => {
    const onClose = jest.fn();
    await renderSheet(true, onClose);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await fireEvent.press(screen.getByLabelText('Dismiss Feeding plan'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
