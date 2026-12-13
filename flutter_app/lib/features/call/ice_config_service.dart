import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../core/network/api_client.dart';

/// ICE serverlar (STUN + TURN) konfiguratsiyasi.
///
/// TURN paroli ilova kodida (APK/IPA) turmaydi — backend login qilgan
/// foydalanuvchiga beradi: `GET /api/turn-credentials`. Javob keshlanadi va
/// parol muddati (ttl) tugashidan oldin yangilanadi.
///
/// Backend javob bermasa qo'ng'iroq to'xtamaydi: STUN zaxirasi qaytariladi,
/// u bilan to'g'ridan-to'g'ri ulanish ko'p tarmoqlarda baribir ishlaydi.
class IceConfigService {
  IceConfigService({required ApiClient apiClient}) : _apiClient = apiClient;

  final ApiClient _apiClient;

  static const Map<String, dynamic> _baseConfig = {
    'sdpSemantics': 'unified-plan',
    'iceTransportPolicy': 'all',
    'iceCandidatePoolSize': 10,
  };

  static const List<Map<String, dynamic>> _stunFallback = [
    {
      'urls': [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
      ],
    },
  ];

  Map<String, dynamic>? _cached;
  DateTime _refreshAfter = DateTime.fromMillisecondsSinceEpoch(0);
  Future<Map<String, dynamic>>? _inflight;

  /// Oxirgi olingan konfiguratsiya yoki STUN zaxirasi (sinxron).
  Map<String, dynamic> get current =>
      _cached ?? {..._baseConfig, 'iceServers': _stunFallback};

  /// PeerConnection yaratishdan oldin chaqiriladi. Kesh yangi bo'lsa darhol
  /// qaytadi; aks holda backend'dan oladi. Hech qachon xato tashlamaydi.
  Future<Map<String, dynamic>> load({
    Duration timeout = const Duration(seconds: 4),
  }) async {
    final cached = _cached;
    if (cached != null && DateTime.now().isBefore(_refreshAfter)) {
      return cached;
    }

    final inflight = _inflight ??= _fetch().whenComplete(() => _inflight = null);
    try {
      return await inflight.timeout(timeout);
    } catch (error) {
      debugPrint('[ICE] TURN ma\'lumotlari olinmadi, zaxira ishlatiladi: $error');
      return current;
    }
  }

  /// Logout'da chaqiriladi — keyingi foydalanuvchi eski parolni olmasin.
  void clear() {
    _cached = null;
    _refreshAfter = DateTime.fromMillisecondsSinceEpoch(0);
  }

  Future<Map<String, dynamic>> _fetch() async {
    final response = await _apiClient.getJson(
      '/api/turn-credentials',
      authenticated: true,
    );
    if (response is! Map) {
      throw const FormatException('turn-credentials: kutilmagan javob');
    }

    final rawServers = response['iceServers'];
    if (rawServers is! List || rawServers.isEmpty) {
      throw const FormatException('turn-credentials: bo\'sh iceServers');
    }

    final iceServers = rawServers
        .whereType<Map>()
        .map((server) => Map<String, dynamic>.from(server))
        .toList(growable: false);

    final ttl = response['ttl'] is num ? (response['ttl'] as num).toInt() : 3600;
    final ttlSeconds = ttl < 60 ? 60 : ttl;

    final config = {..._baseConfig, 'iceServers': iceServers};
    _cached = config;
    // Parol muddati tugashidan ancha oldin (80%) yangilanadi.
    _refreshAfter =
        DateTime.now().add(Duration(milliseconds: ttlSeconds * 800));
    return config;
  }
}
