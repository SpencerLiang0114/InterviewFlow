export function applicantRoomVersion(roomId: string, questions: { question_id: string }[]) {
  return [roomId, ...questions.map((q) => q.question_id)].join('|');
}

export function staffRoomVersion(
  roomId: string,
  joinedAt: string | null,
  questions: { question_id: string; released_at: string | null }[],
) {
  return [roomId, joinedAt, ...questions.map((q) => q.question_id + (q.released_at ?? ''))].join(
    '|',
  );
}
