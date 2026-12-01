// ============================================================
//  サイト設定（公開前にここを書き換えてください）
// ============================================================
window.APP_CONFIG = {
  // サイト名（「地理院地図」「地理院タイル」など他者の登録商標は使わないこと）
  siteName: "我が家の防災カルテ",

  // 運営者情報（about.html の各ページに表示されます）
  operator: {
    name: "我が家の防災カルテ",
    // お問い合わせ先：GoogleフォームのURL（https://〜）を入れると「お問い合わせフォーム」のリンクで表示。
    // メールアドレスを入れた場合はそのまま文字で表示される
    contact: "https://docs.google.com/forms/d/e/1FAIpQLSdBbhjtG0vsN2ky7pj_ojjBf6g0kr0nJC1RJyZCmt9u_Mzdpw/viewform",
  },

  // 規約・ポリシーの制定日（about.html に表示）
  policyDate: "2026年12月1日",

  // アフィリエイト（購入リンク）
  affiliate: {
    enabled: true,          // false にすると購入リンクを一切表示しない
    amazonTag: "bousaikarte-22",          // AmazonアソシエイトのトラッキングID（例: "yourid-22"）。空なら通常のリンク
    rakutenAffiliateId: "", // 楽天アフィリエイトID（例: "1a2b3c4d.5e6f7a8b.1a2b3c4d.5e6f7a8b"）。空なら通常のリンク
  },
};
