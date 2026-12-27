// Mirror the 201 envelope for both first sends and idempotent replays.
export function offerReceipt(_path: string, request: { params: { path: { id: string } } }) {
  const { id } = request.params.path;
  return {
    response: { status: 201 },
    data: { data: { id, state: 'offered', offer: { id: 'offer-' + id, state: 'offered' } } },
  };
}
