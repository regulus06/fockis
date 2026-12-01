import { Module } from "@nestjs/common";

import { MongooseModule } from "@nestjs/mongoose";

import { MapController } from "./map.controller";

import { MapService } from "./map.service";

import {
  MapPermissionGuard,
  MapManagementGuard,
} from "./map.guard";

import {
  FockisAddress,
  FockisAddressSchema,
} from "./schemas/fockis-address.schema";

import {
  AddressRequest,
  AddressRequestSchema,
} from "./schemas/address-request.schema";

import { GeoService } from "./geo/geo.service";
import { PlacesService } from "./places/places.service";
import { MapsController } from "./places/maps.controller";
import { AddressVerificationController } from "./places/address-verification.controller";
import { AddressVerificationService } from "./places/address-verification.service";
import { PublicPlacesAdminController, PublicPlacesController } from "./places/public-places.controller";
import { PublicPlacesService } from "./places/public-places.service";
import { CHANGE_REQUEST_MODEL, ChangeRequestSchema, PlaceChangesService } from "./places/place-changes.service";
import { PublicPlace, PublicPlaceSchema } from "./places/public-place.schema";
import { NotificationsModule } from "../notifications/notifications.module";
import { MapAvailabilityService } from "./ops/availability.service";
import { MapOpsAdminController, MapOpsController, MapOpsOverviewService } from "./ops/map-ops.controller";
import { MAP_OPS_SCHEMAS } from "./ops/map-ops.schemas";
import { RoadReportsService } from "./ops/road-reports.service";
import { DeliveryAdminController, DeliveryController } from "./delivery/delivery.controller";
import { DELIVERY_SCHEMAS } from "./delivery/delivery.schemas";
import { DeliveryService } from "./delivery/delivery.service";
import { DeliveryIdentityService, IDENTITY_SCHEMAS } from "./delivery/delivery-identity.service";
import { SupportAttachmentsService } from "../support/services/support-attachments.service";
import { UploadsModule } from "../uploads/uploads.module";
import {
  MapCounter,
  MapCounterSchema,
  SavedLocation,
  SavedLocationSchema,
  SavedRoute,
  SavedRouteSchema,
} from "./places/place.schemas";

@Module({
  imports: [
    NotificationsModule,
    UploadsModule,
    MongooseModule.forFeature([
      {
        name: FockisAddress.name,
        schema: FockisAddressSchema,
      },
      {
        name: AddressRequest.name,
        schema: AddressRequestSchema,
      },
      { name: SavedLocation.name, schema: SavedLocationSchema },
      { name: MapCounter.name, schema: MapCounterSchema },
      { name: SavedRoute.name, schema: SavedRouteSchema },
      { name: PublicPlace.name, schema: PublicPlaceSchema },
      { name: CHANGE_REQUEST_MODEL, schema: ChangeRequestSchema },
      ...MAP_OPS_SCHEMAS,
      ...DELIVERY_SCHEMAS,
      ...IDENTITY_SCHEMAS,
    ]),
  ],

  controllers: [
    MapController,
    MapsController,
    AddressVerificationController,
    PublicPlacesController,
    PublicPlacesAdminController,
    MapOpsController,
    MapOpsAdminController,
    DeliveryController,
    DeliveryAdminController,
  ],

  providers: [
    MapService,
    MapPermissionGuard,
    MapManagementGuard,
    GeoService,
    PlacesService,
    AddressVerificationService,
    PublicPlacesService,
    PlaceChangesService,
    MapAvailabilityService,
    RoadReportsService,
    MapOpsOverviewService,
    DeliveryService,
    DeliveryIdentityService,
    SupportAttachmentsService,
  ],

  exports: [
    MapService,
    GeoService,
    PlacesService,
    MapAvailabilityService,
  ],
})
export class MapModule {}