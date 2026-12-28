import test from 'node:test';
import assert from 'node:assert/strict';
import { authErrorMessage } from '../src/auth-messages.ts';

test('Auth UI explains Supabase email send limit without suggesting bypass', () => {
  assert.match(authErrorMessage({code:'over_email_send_rate_limit',message:'email rate limit exceeded',status:429}), /hạn mức gửi email/);
});
test('Auth UI distinguishes invalid credentials and unconfirmed email', () => {
  assert.match(authErrorMessage({code:'email_not_confirmed'}), /chưa được xác minh/);
  assert.match(authErrorMessage({code:'invalid_credentials'}), /Email hoặc mật khẩu chưa đúng/);
});
test('Auth UI distinguishes connectivity, API key, and SMTP authorization', () => {
  assert.match(authErrorMessage({name:'AuthRetryableFetchError',message:'Failed to fetch'}), /Kiểm tra mạng/);
  assert.match(authErrorMessage({message:'Invalid API key'}), /publishable key/);
  assert.match(authErrorMessage({code:'email_address_not_authorized'}), /SMTP/);
});
test('Auth UI never echoes an unknown provider message or credential', () => {
  assert.doesNotMatch(authErrorMessage({message:'temporary private test credential'}), /private test credential/);
});
