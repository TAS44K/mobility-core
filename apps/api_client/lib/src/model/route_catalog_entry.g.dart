// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'route_catalog_entry.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$RouteCatalogEntry extends RouteCatalogEntry {
  @override
  final Route route;
  @override
  final BuiltList<Pattern> patterns;
  @override
  final BuiltList<PatternVersion> versions;
  @override
  final BuiltList<Schedule> schedules;

  factory _$RouteCatalogEntry(
          [void Function(RouteCatalogEntryBuilder)? updates]) =>
      (RouteCatalogEntryBuilder()..update(updates))._build();

  _$RouteCatalogEntry._(
      {required this.route,
      required this.patterns,
      required this.versions,
      required this.schedules})
      : super._();
  @override
  RouteCatalogEntry rebuild(void Function(RouteCatalogEntryBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  RouteCatalogEntryBuilder toBuilder() =>
      RouteCatalogEntryBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is RouteCatalogEntry &&
        route == other.route &&
        patterns == other.patterns &&
        versions == other.versions &&
        schedules == other.schedules;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, route.hashCode);
    _$hash = $jc(_$hash, patterns.hashCode);
    _$hash = $jc(_$hash, versions.hashCode);
    _$hash = $jc(_$hash, schedules.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'RouteCatalogEntry')
          ..add('route', route)
          ..add('patterns', patterns)
          ..add('versions', versions)
          ..add('schedules', schedules))
        .toString();
  }
}

class RouteCatalogEntryBuilder
    implements Builder<RouteCatalogEntry, RouteCatalogEntryBuilder> {
  _$RouteCatalogEntry? _$v;

  RouteBuilder? _route;
  RouteBuilder get route => _$this._route ??= RouteBuilder();
  set route(RouteBuilder? route) => _$this._route = route;

  ListBuilder<Pattern>? _patterns;
  ListBuilder<Pattern> get patterns =>
      _$this._patterns ??= ListBuilder<Pattern>();
  set patterns(ListBuilder<Pattern>? patterns) => _$this._patterns = patterns;

  ListBuilder<PatternVersion>? _versions;
  ListBuilder<PatternVersion> get versions =>
      _$this._versions ??= ListBuilder<PatternVersion>();
  set versions(ListBuilder<PatternVersion>? versions) =>
      _$this._versions = versions;

  ListBuilder<Schedule>? _schedules;
  ListBuilder<Schedule> get schedules =>
      _$this._schedules ??= ListBuilder<Schedule>();
  set schedules(ListBuilder<Schedule>? schedules) =>
      _$this._schedules = schedules;

  RouteCatalogEntryBuilder() {
    RouteCatalogEntry._defaults(this);
  }

  RouteCatalogEntryBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _route = $v.route.toBuilder();
      _patterns = $v.patterns.toBuilder();
      _versions = $v.versions.toBuilder();
      _schedules = $v.schedules.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(RouteCatalogEntry other) {
    _$v = other as _$RouteCatalogEntry;
  }

  @override
  void update(void Function(RouteCatalogEntryBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  RouteCatalogEntry build() => _build();

  _$RouteCatalogEntry _build() {
    _$RouteCatalogEntry _$result;
    try {
      _$result = _$v ??
          _$RouteCatalogEntry._(
            route: route.build(),
            patterns: patterns.build(),
            versions: versions.build(),
            schedules: schedules.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'route';
        route.build();
        _$failedField = 'patterns';
        patterns.build();
        _$failedField = 'versions';
        versions.build();
        _$failedField = 'schedules';
        schedules.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'RouteCatalogEntry', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
