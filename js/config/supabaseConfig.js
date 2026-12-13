/**
 * Supabase 프로젝트 설정 파일
 * 1. https://supabase.com 에서 프로젝트 생성
 * 2. Project Settings -> API 메뉴에서 Project URL과 anon public 키를 복사해 아래에 입력하세요.
 */
export const SUPABASE_URL = 'https://lfkhnpounfguyegwkcdd.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imxma2hucG91bmZndXllZ3drY2RkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNzI4MjgsImV4cCI6MjExMjc0ODgyOH0._sqS6sbTpCqSC3ATNTjKdJAVsN9gQXoQK5ECSoVP5lw';

let supabaseClientInstance = null;

/**
 * Supabase 키가 실제 값으로 입력되었는지 확인
 */
export function isSupabaseConfigured() {
  return Boolean(
    SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    !SUPABASE_URL.includes('YOUR_PROJECT_REF') &&
    !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
  );
}

/**
 * Supabase 클라이언트 싱글톤 반환 (미설정 시 null 반환 -> localStorage 자동 폴백)
 */
export function getSupabaseClient() {
  if (!isSupabaseConfigured()) return null;
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.warn('Supabase SDK가 아직 로드되지 않았습니다.');
    return null;
  }
  if (!supabaseClientInstance) {
    supabaseClientInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return supabaseClientInstance;
}