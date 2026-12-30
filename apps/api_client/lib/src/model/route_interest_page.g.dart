// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'route_interest_page.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$RouteInterestPage extends RouteInterestPage {
  @override
  final BuiltList<RouteInterest> data;
  @override
  final CommuteRequestPagePage page;

  factory _$RouteInterestPage(
          [void Function(RouteInterestPageBuilder)? updates]) =>
      (RouteInterestPageBuilder()..update(updates))._build();

  _$RouteInterestPage._({required this.data, required this.page}) : super._();
  @override
  RouteInterestPage rebuild(void Function(RouteInterestPageBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  RouteInterestPageBuilder toBuilder() =>
      RouteInterestPageBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is RouteInterestPage &&
        data == other.data &&
        page == other.page;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, data.hashCode);
    _$hash = $jc(_$hash, page.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'RouteInterestPage')
          ..add('data', data)
          ..add('page', page))
        .toString();
  }
}

class RouteInterestPageBuilder
    implements Builder<RouteInterestPage, RouteInterestPageBuilder> {
  _$RouteInterestPage? _$v;

  ListBuilder<RouteInterest>? _data;
  ListBuilder<RouteInterest> get data =>
      _$this._data ??= ListBuilder<RouteInterest>();
  set data(ListBuilder<RouteInterest>? data) => _$this._data = data;

  CommuteRequestPagePageBuilder? _page;
  CommuteRequestPagePageBuilder get page =>
      _$this._page ??= CommuteRequestPagePageBuilder();
  set page(CommuteRequestPagePageBuilder? page) => _$this._page = page;

  RouteInterestPageBuilder() {
    RouteInterestPage._defaults(this);
  }

  RouteInterestPageBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _page = $v.page.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(RouteInterestPage other) {
    _$v = other as _$RouteInterestPage;
  }

  @override
  void update(void Function(RouteInterestPageBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  RouteInterestPage build() => _build();

  _$RouteInterestPage _build() {
    _$RouteInterestPage _$result;
    try {
      _$result = _$v ??
          _$RouteInterestPage._(
            data: data.build(),
            page: page.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
        _$failedField = 'page';
        page.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'RouteInterestPage', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
