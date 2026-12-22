const minimumPasswordLength = 6;
const newPasswordGuidance = 'Use at least 6 characters.';

bool _isCommonPassword(String value) {
  final letters = value.toLowerCase().replaceAll(
    RegExp(r'[^\p{L}]', unicode: true),
    '',
  );
  return RegExp(r'^(.{1,8})\1+$', unicode: true).hasMatch(value) ||
      const {
        'password',
        'passwordpassword',
        'passwrd',
        'psswrd',
        'qwerty',
        'qwertyuiop',
        'qwertyuiopasdfgh',
        'letmein',
        'dragon',
        'monkey',
        'welcome',
        'trotxi',
        'iloveyou',
      }.contains(letters) ||
      RegExp(r'^\s*\d+\s*$').hasMatch(value) ||
      value.trim().isEmpty ||
      const [
        'abcdefghijklmnopqrstuvwxyz',
        'zyxwvutsrqponmlkjihgfedcba',
        'qwertyuiopasdfghjklzxcvbnm',
      ].any((sequence) => sequence.contains(value.toLowerCase()));
}

String? validateNewPassword(String? value) {
  if (value == null || value.runes.length < minimumPasswordLength) {
    return newPasswordGuidance;
  }
  if (value.length > 128) return 'Password is too long.';
  if (_isCommonPassword(value)) return 'Choose a less common password.';
  return null;
}
