/** Return actionable localized guidance, never raw provider payloads or tokens. */
export function authErrorMessage(error: unknown): string {
  const e = error as { code?: string; status?: number; name?: string; message?: string } | null;
  const details = [e?.code, e?.name, e?.message].join(" ").toLowerCase();
  if (/over_email_send_rate_limit|email rate limit|email send rate/.test(details))
    return "Đã vượt hạn mức gửi email xác minh/đặt lại mật khẩu của dịch vụ đăng nhập. Nếu đã có email, hãy sử dụng liên kết đã nhận; nếu chưa, chờ hết hạn mức rồi thử lại. Không cần đăng ký liên tục.";
  if (/email_not_confirmed|email not confirmed|email_not_verified/.test(details))
    return "Email chưa được xác minh. Kiểm tra hộp thư hoặc thư rác, mở liên kết xác minh rồi trở lại đăng nhập.";
  if (/invalid_credentials|invalid login credentials|invalid email or password/.test(details))
    return "Email hoặc mật khẩu chưa đúng. Hãy kiểm tra thông tin hoặc chọn Quên mật khẩu.";
  if (/email_address_not_authorized|email address.*not authorized|recipient.*not authorized|error sending.*email/.test(details))
    return "Dịch vụ gửi email chưa gửi được thư xác minh/đặt lại. Kiểm tra giới hạn email và cấu hình SMTP của Supabase.";
  if (/weak_password|password should|password.*at least/.test(details))
    return "Mật khẩu chưa đủ mạnh. Dùng ít nhất 8 ký tự và tuân thủ chính sách mật khẩu của Supabase.";
  if (/signup_disabled|signups not allowed/.test(details))
    return "Đăng ký tài khoản đang bị tắt trên Supabase. Liên hệ chủ triển khai ứng dụng.";
  if (/auth_relay_unavailable|auth_relay_response/.test(details))
    return "Máy chủ Bếp Nhà chưa kết nối được Supabase Auth. Hãy kiểm tra mạng bằng node scripts/check-auth-connection.mjs.";
  if (/authretryablefetcherror|failed to fetch|networkerror|network request failed|load failed|fetch failed/.test(details) || e?.status === 0)
    return "Không thể kết nối dịch vụ đăng nhập. Kiểm tra mạng và địa chỉ dự án Supabase; nếu lỗi tiếp diễn, kiểm tra SUPABASE_URL và publishable key ở máy chủ.";
  if (/invalid api key|invalid_api_key|no api key/.test(details))
    return "Cấu hình xác thực máy chủ chưa đúng. Kiểm tra SUPABASE_URL và publishable key của cùng dự án.";
  if (e?.status === 429 || /rate.limit|over_request_rate_limit/.test(details))
    return "Quá nhiều yêu cầu đăng nhập. Hãy chờ một lúc rồi thử lại.";
  if (/otp_expired|token.*expired|invalid.*token|flow_state_not_found/.test(details))
    return "Liên kết xác thực đã hết hạn hoặc không hợp lệ. Hãy yêu cầu liên kết mới nếu cần.";
  if (/email_address_invalid|invalid email/.test(details))
    return "Địa chỉ email chưa hợp lệ. Hãy kiểm tra lại.";
  if (/user_already_exists|user already registered/.test(details))
    return "Thử đăng nhập hoặc dùng Quên mật khẩu nếu bạn đã đăng ký trước đây.";
  return "Không thể hoàn tất xác thực. Hãy kiểm tra thông tin, kết nối mạng rồi thử lại.";
}
