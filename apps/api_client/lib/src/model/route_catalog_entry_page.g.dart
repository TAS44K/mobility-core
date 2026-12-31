// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'route_catalog_entry_page.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$RouteCatalogEntryPage extends RouteCatalogEntryPage {
  @override
  final BuiltList<RouteCatalogEntry> data;
  @override
  final CommuteRequestPagePage page;

  factory _$RouteCatalogEntryPage(
          [void Function(RouteCatalogEntryPageBuilder)? updates]) =>
      (RouteCatalogEntryPageBuilder()..update(updates))._build();

  _$RouteCatalogEntryPage._({required this.data, required this.page})
      : super._();
  @override
  RouteCatalogEntryPage rebuild(
          void Function(RouteCatalogEntryPageBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  RouteCatalogEntryPageBuilder toBuilder() =>
      RouteCatalogEntryPageBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is RouteCatalogEntryPage &&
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
    return (newBuiltValueToStringHelper(r'RouteCatalogEntryPage')
          ..add('data', data)
          ..add('page', page))
        .toString();
  }
}

class RouteCatalogEntryPageBuilder
    implements Builder<RouteCatalogEntryPage, RouteCatalogEntryPageBuilder> {
  _$RouteCatalogEntryPage? _$v;

  ListBuilder<RouteCatalogEntry>? _data;
  ListBuilder<RouteCatalogEntry> get data =>
      _$this._data ??= ListBuilder<RouteCatalogEntry>();
  set data(ListBuilder<RouteCatalogEntry>? data) => _$this._data = data;

  CommuteRequestPagePageBuilder? _page;
  CommuteRequestPagePageBuilder get page =>
      _$this._page ??= CommuteRequestPagePageBuilder();
  set page(CommuteRequestPagePageBuilder? page) => _$this._page = page;

  RouteCatalogEntryPageBuilder() {
    RouteCatalogEntryPage._defaults(this);
  }

  RouteCatalogEntryPageBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _page = $v.page.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(RouteCatalogEntryPage other) {
    _$v = other as _$RouteCatalogEntryPage;
  }

  @override
  void update(void Function(RouteCatalogEntryPageBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  RouteCatalogEntryPage build() => _build();

  _$RouteCatalogEntryPage _build() {
    _$RouteCatalogEntryPage _$result;
    try {
      _$result = _$v ??
          _$RouteCatalogEntryPage._(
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
            r'RouteCatalogEntryPage', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
