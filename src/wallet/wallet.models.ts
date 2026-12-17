import {
  Field,
  GraphQLISODateTime,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { TransactionStatus } from '../generated/prisma/enums.js';

registerEnumType(TransactionStatus, { name: 'TransactionStatus' });

@ObjectType('WalletTransaction')
export class WalletTransactionModel {
  @Field(() => Int)
  id!: number;

  @Field(() => String)
  amount!: string;

  @Field(() => TransactionStatus)
  status!: TransactionStatus;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}

@ObjectType('WalletAccount')
export class WalletAccountModel {
  @Field(() => Int)
  id!: number;

  @Field(() => String)
  currency!: string;

  @Field(() => String)
  balance!: string;

  @Field(() => String)
  available!: string;

  @Field(() => [WalletTransactionModel])
  transactions!: WalletTransactionModel[];
}

@ObjectType('MonthlyStats')
export class MonthlyStatsModel {
  @Field(() => String)
  month!: string;

  @Field(() => String)
  currency!: string;

  @Field(() => String)
  income!: string;

  @Field(() => String)
  expense!: string;

  @Field(() => Int)
  count!: number;
}

@ObjectType('WalletUser')
export class WalletUserModel {
  @Field(() => String)
  name!: string;

  @Field(() => [WalletAccountModel])
  accounts!: WalletAccountModel[];

  @Field(() => [MonthlyStatsModel])
  monthlyStats!: MonthlyStatsModel[];
}
