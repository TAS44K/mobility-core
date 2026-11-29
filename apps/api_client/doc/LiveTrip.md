# trotxi_api_client.model.LiveTrip

## Load the model package
```dart
import 'package:trotxi_api_client/api.dart';
```

## Properties
Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**trip** | [**Trip**](Trip.md) | Current trip details included with the live snapshot so clients do not issue a second read. |
**tripId** | **String** |  |
**patternVersionId** | **String** |  |
**geometryId** | **String** |  |
**riderPickupOccurrenceId** | **String** |  |
**lastReachedStopOccurrenceId** | **String** | Last stop arrival recorded by the driver or Operations. This is progress evidence, not proof that the vehicle remains at that stop. | [optional]
**state** | **String** |  |
**position** | [**LiveTripPosition**](LiveTripPosition.md) |  |
**etas** | [**BuiltList&lt;StopEta&gt;**](StopEta.md) |  |
**serverTime** | [**DateTime**](DateTime.md) |  |

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
