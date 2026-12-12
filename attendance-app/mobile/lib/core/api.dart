import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiException implements Exception {
  ApiException(this.status, this.message, [this.code]);
  final int status;
  final String message;
  final String? code;

  @override
  String toString() => message;
}

/// Client gọi backend và giữ trạng thái đăng nhập. Token nằm trong kho khóa an toàn của hệ điều hành.
class Api extends ChangeNotifier {
  Api._();
  static final Api instance = Api._();

  static const _secure = FlutterSecureStorage();
  String baseUrl = 'http://10.0.2.2:3000'; // địa chỉ máy host khi chạy trên Android emulator
  String? _token;
  Map<String, dynamic>? user;

  bool get loggedIn => _token != null && user != null;
  bool get isManager => user?['role'] == 'manager';

  Future<void> restore() async {
    final prefs = await SharedPreferences.getInstance();
    baseUrl = prefs.getString('baseUrl') ?? baseUrl;
    _token = await _secure.read(key: 'token');
    if (_token != null) {
      try {
        final me = await get('/api/me');
        user = Map<String, dynamic>.from(me['user'] as Map);
      } on ApiException catch (e) {
        if (e.status == 401) {
          await forgetSession();
        } else {
          // Mất mạng hoặc server lỗi: về màn hình đăng nhập, token vẫn còn trong kho để lần mở app sau thử lại.
          _token = null;
          user = null;
        }
      }
    }
    notifyListeners();
  }

  Future<void> setBaseUrl(String url) async {
    var v = url.trim();
    while (v.endsWith('/')) {
      v = v.substring(0, v.length - 1);
    }
    baseUrl = v;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('baseUrl', v);
  }

  Future<void> _setSession(Map<String, dynamic> res) async {
    _token = res['token'] as String;
    user = Map<String, dynamic>.from(res['user'] as Map);
    await _secure.write(key: 'token', value: _token);
    notifyListeners();
  }

  Future<void> login(String code, String password) async {
    final res = await post('/api/auth/login', {'employee_code': code, 'password': password});
    await _setSession(res);
  }

  Future<void> changePassword(String oldPw, String newPw) async {
    final res = await post('/api/auth/change-password', {'old_password': oldPw, 'new_password': newPw});
    await _setSession(res);
  }

  /// Báo máy chủ rồi mới xóa phiên ở máy. Máy chủ ghi lại lần đăng xuất và, nếu nhân viên đang trong giờ làm,
  /// gửi thông báo cho quản lý. Mất mạng thì ném ApiException (status 0) và chưa đăng xuất: màn hình gọi
  /// quyết định có [forgetSession] hay không.
  Future<void> logout() async {
    if (_token != null) {
      try {
        await post('/api/auth/logout');
      } on ApiException catch (e) {
        if (e.status != 404) rethrow; // máy chủ bản cũ chưa có API này: vẫn đăng xuất
      }
    }
    await forgetSession();
  }

  /// Chỉ xóa phiên ở máy, không báo máy chủ (phiên đã hết hạn, hoặc người dùng chọn đăng xuất khi mất mạng).
  Future<void> forgetSession() async {
    _token = null;
    user = null;
    await _secure.delete(key: 'token');
    notifyListeners();
  }

  Future<Map<String, dynamic>> get(String path, [Map<String, String>? query]) => _send('GET', path, query: query);
  Future<Map<String, dynamic>> post(String path, [Map<String, dynamic>? body]) => _send('POST', path, body: body ?? {});
  Future<Map<String, dynamic>> put(String path, Map<String, dynamic> body) => _send('PUT', path, body: body);
  Future<Map<String, dynamic>> patch(String path, Map<String, dynamic> body) => _send('PATCH', path, body: body);
  Future<Map<String, dynamic>> delete(String path) => _send('DELETE', path);

  Future<Map<String, dynamic>> _send(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? query,
  }) async {
    var uri = Uri.parse('$baseUrl$path');
    if (query != null && query.isNotEmpty) uri = uri.replace(queryParameters: query);
    final headers = <String, String>{
      'content-type': 'application/json',
      if (_token != null) 'authorization': 'Bearer $_token',
    };
    final payload = body == null ? null : jsonEncode(body);

    http.Response res;
    try {
      final Future<http.Response> req;
      switch (method) {
        case 'GET':
          req = http.get(uri, headers: headers);
        case 'POST':
          req = http.post(uri, headers: headers, body: payload);
        case 'PUT':
          req = http.put(uri, headers: headers, body: payload);
        case 'PATCH':
          req = http.patch(uri, headers: headers, body: payload);
        case 'DELETE':
          req = http.delete(uri, headers: headers);
        default:
          throw ArgumentError('method $method');
      }
      res = await req.timeout(const Duration(seconds: 15));
    } on TimeoutException {
      throw ApiException(0, 'Máy chủ phản hồi quá lâu, thử lại sau');
    } catch (_) {
      throw ApiException(0, 'Không kết nối được máy chủ ($baseUrl)');
    }

    Map<String, dynamic> data = {};
    if (res.body.isNotEmpty) {
      try {
        final decoded = jsonDecode(utf8.decode(res.bodyBytes));
        if (decoded is Map<String, dynamic>) data = decoded;
      } catch (_) {
        throw ApiException(res.statusCode, 'Phản hồi không hợp lệ từ máy chủ');
      }
    }
    if (res.statusCode >= 400) {
      final e = ApiException(res.statusCode, (data['error'] as String?) ?? 'Có lỗi xảy ra', data['code'] as String?);
      if (res.statusCode == 401 && _token != null && path != '/api/auth/login') await forgetSession();
      throw e;
    }
    return data;
  }
}
