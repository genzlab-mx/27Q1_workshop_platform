// 공개되어도 되는 값만 둡니다. 비밀번호와 비밀 키는 Supabase secrets 에만 넣습니다.
window.WORKSHOP_CONFIG = {
  supabaseUrl: "",      // 예: https://abcdefgh.supabase.co
  supabaseKey: "",      // publishable 키: sb_publishable_...
  sessionCode: "27q1",  // supabase/core.sql 맨 아래의 첫 세션 코드와 같아야 합니다
};
