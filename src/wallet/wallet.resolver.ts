import { Args, Info, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import {
  getNamedType,
  isObjectType,
  type GraphQLResolveInfo,
  type FieldNode,
  type GraphQLObjectType,
} from 'graphql';
import { collectSubfields } from 'graphql/execution/collectFields.js';
import { Transaction } from '../generated/prisma/client.js';
import { WalletService } from './wallet.service.js';
import { WalletTransactionModel, WalletUserModel } from './wallet.models.js';

@Resolver()
export class WalletResolver {
  constructor(private readonly walletService: WalletService) {}

  @Query(() => WalletUserModel, { nullable: true })
  user(
    @Args('name', { type: () => String }) name: string,
    @Info() info: GraphQLResolveInfo,
  ): Promise<WalletUserModel | null> {
    const userType = getNamedType(info.returnType);
    const accountType = info.schema.getType('WalletAccount');
    if (!isObjectType(userType) || !isObjectType(accountType)) {
      throw new Error('Invalid wallet schema');
    }
    // Use GraphQL's field collector so fragments, aliases and directives match execution.
    const children = (type: GraphQLObjectType, nodes: readonly FieldNode[]) =>
      [
        ...collectSubfields(
          info.schema,
          info.fragments,
          info.variableValues,
          type,
          nodes,
        ).values(),
      ].flat();
    const userFields = children(userType, info.fieldNodes);
    const accounts = userFields.filter(
      (field) => field.name.value === 'accounts',
    );
    return this.walletService.getUser(name, {
      accounts: accounts.length > 0,
      transactions: children(accountType, accounts).some(
        (field) => field.name.value === 'transactions',
      ),
      monthlyStats: userFields.some(
        (field) => field.name.value === 'monthlyStats',
      ),
    });
  }

  @Mutation(() => WalletTransactionModel)
  async deposit(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => String }) amount: string,
    @Args('idempotencyKey', { type: () => String }) idempotencyKey: string,
  ): Promise<WalletTransactionModel> {
    return this.toModel(
      await this.walletService.deposit(accountId, amount, idempotencyKey),
    );
  }

  @Mutation(() => WalletTransactionModel)
  async withdraw(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => String }) amount: string,
    @Args('idempotencyKey', { type: () => String }) idempotencyKey: string,
  ): Promise<WalletTransactionModel> {
    return this.toModel(
      await this.walletService.withdraw(accountId, amount, idempotencyKey),
    );
  }

  @Mutation(() => WalletTransactionModel)
  async transfer(
    @Args('fromAccountId', { type: () => Int }) fromAccountId: number,
    @Args('toAccountId', { type: () => Int }) toAccountId: number,
    @Args('amount', { type: () => String }) amount: string,
    @Args('idempotencyKey', { type: () => String }) idempotencyKey: string,
  ): Promise<WalletTransactionModel> {
    return this.toModel(
      await this.walletService.transfer(
        fromAccountId,
        toAccountId,
        amount,
        idempotencyKey,
      ),
    );
  }

  private toModel(transaction: Transaction): WalletTransactionModel {
    return {
      id: transaction.id,
      amount: transaction.amount.toFixed(2),
      status: transaction.status,
      createdAt: transaction.createdAt,
    };
  }
}
