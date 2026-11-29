// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'driver_contact.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const DriverContactReasonEnum _$driverContactReasonEnum_notAssigned =
    const DriverContactReasonEnum._('notAssigned');
const DriverContactReasonEnum _$driverContactReasonEnum_notAvailable =
    const DriverContactReasonEnum._('notAvailable');
const DriverContactReasonEnum _$driverContactReasonEnum_journeyEnded =
    const DriverContactReasonEnum._('journeyEnded');

DriverContactReasonEnum _$driverContactReasonEnumValueOf(String name) {
  switch (name) {
    case 'notAssigned':
      return _$driverContactReasonEnum_notAssigned;
    case 'notAvailable':
      return _$driverContactReasonEnum_notAvailable;
    case 'journeyEnded':
      return _$driverContactReasonEnum_journeyEnded;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<DriverContactReasonEnum> _$driverContactReasonEnumValues =
    BuiltSet<DriverContactReasonEnum>(const <DriverContactReasonEnum>[
  _$driverContactReasonEnum_notAssigned,
  _$driverContactReasonEnum_notAvailable,
  _$driverContactReasonEnum_journeyEnded,
]);

Serializer<DriverContactReasonEnum> _$driverContactReasonEnumSerializer =
    _$DriverContactReasonEnumSerializer();

class _$DriverContactReasonEnumSerializer
    implements PrimitiveSerializer<DriverContactReasonEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'notAssigned': 'not_assigned',
    'notAvailable': 'not_available',
    'journeyEnded': 'journey_ended',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'not_assigned': 'notAssigned',
    'not_available': 'notAvailable',
    'journey_ended': 'journeyEnded',
  };

  @override
  final Iterable<Type> types = const <Type>[DriverContactReasonEnum];
  @override
  final String wireName = 'DriverContactReasonEnum';

  @override
  Object serialize(Serializers serializers, DriverContactReasonEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  DriverContactReasonEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      DriverContactReasonEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$DriverContact extends DriverContact {
  @override
  final bool available;
  @override
  final String? name;
  @override
  final String? phone;
  @override
  final DriverContactReasonEnum? reason;

  factory _$DriverContact([void Function(DriverContactBuilder)? updates]) =>
      (DriverContactBuilder()..update(updates))._build();

  _$DriverContact._(
      {required this.available, this.name, this.phone, this.reason})
      : super._();
  @override
  DriverContact rebuild(void Function(DriverContactBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  DriverContactBuilder toBuilder() => DriverContactBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is DriverContact &&
        available == other.available &&
        name == other.name &&
        phone == other.phone &&
        reason == other.reason;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, available.hashCode);
    _$hash = $jc(_$hash, name.hashCode);
    _$hash = $jc(_$hash, phone.hashCode);
    _$hash = $jc(_$hash, reason.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'DriverContact')
          ..add('available', available)
          ..add('name', name)
          ..add('phone', phone)
          ..add('reason', reason))
        .toString();
  }
}

class DriverContactBuilder
    implements Builder<DriverContact, DriverContactBuilder> {
  _$DriverContact? _$v;

  bool? _available;
  bool? get available => _$this._available;
  set available(bool? available) => _$this._available = available;

  String? _name;
  String? get name => _$this._name;
  set name(String? name) => _$this._name = name;

  String? _phone;
  String? get phone => _$this._phone;
  set phone(String? phone) => _$this._phone = phone;

  DriverContactReasonEnum? _reason;
  DriverContactReasonEnum? get reason => _$this._reason;
  set reason(DriverContactReasonEnum? reason) => _$this._reason = reason;

  DriverContactBuilder() {
    DriverContact._defaults(this);
  }

  DriverContactBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _available = $v.available;
      _name = $v.name;
      _phone = $v.phone;
      _reason = $v.reason;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(DriverContact other) {
    _$v = other as _$DriverContact;
  }

  @override
  void update(void Function(DriverContactBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  DriverContact build() => _build();

  _$DriverContact _build() {
    final _$result = _$v ??
        _$DriverContact._(
          available: BuiltValueNullFieldError.checkNotNull(
              available, r'DriverContact', 'available'),
          name: name,
          phone: phone,
          reason: reason,
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
