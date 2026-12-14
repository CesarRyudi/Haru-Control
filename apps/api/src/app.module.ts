import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { buildPinoHttpOptions } from "./common/logging/logger.config";
import { AuthModule } from "./modules/auth/auth.module";
import { CategoriesModule } from "./modules/categories/categories.module";
import { ClientLogsModule } from "./modules/client-logs/client-logs.module";
import { CustomersModule } from "./modules/customers/customers.module";
import { ManufacturingModule } from "./modules/manufacturing/manufacturing.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { ProductsModule } from "./modules/products/products.module";
import { StockModule } from "./modules/stock/stock.module";
import { SubcategoriesModule } from "./modules/subcategories/subcategories.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    LoggerModule.forRoot({
      pinoHttp: buildPinoHttpOptions(),
    }),
    PrismaModule,
    AuthModule,
    ClientLogsModule,
    ProductsModule,
    CategoriesModule,
    SubcategoriesModule,
    OrdersModule,
    StockModule,
    CustomersModule,
    ManufacturingModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
