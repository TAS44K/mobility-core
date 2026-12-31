# trotxi_api_client.model.Reservation

## Load the model package
```dart
import 'package:trotxi_api_client/api.dart';
```

## Properties
Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**id** | **String** |  |
**tripId** | **String** |  |
**travelDate** | [**Date**](Date.md) |  |
**tripStatus** | **String** |  | [optional]
**tripScheduledAt** | [**DateTime**](DateTime.md) |  | [optional]
**direction** | **String** |  |
**status** | **String** |  |
**pickupOccurrenceId** | **String** |  |
**dropoffOccurrenceId** | **String** |  |
**source_** | **String** |  |
**journeyConfirmed** | **bool** | Travel is confirmed; pending status means Ops has not allocated a bus seat yet. | [optional]
**createdAt** | [**DateTime**](DateTime.md) |  |
**updatedAt** | [**DateTime**](DateTime.md) |  |
**version** | **int** |  |

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
