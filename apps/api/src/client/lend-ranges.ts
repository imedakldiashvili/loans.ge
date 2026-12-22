import { Prisma } from '@prisma/client';
import { LendRange } from '@loans/shared';
import { PrismaService } from '../core/prisma.service';
import { cardRange } from '../partner/catalog';

export type OrgLendRange = LendRange & { OrganizationID: number; ProductTypeID: number };

/** Amount ranges of the partners' enabled offer cards (nothing else of the cards). */
export const lendRanges = async (prisma: PrismaService, product: Prisma.PartnerProductWhereInput = {}): Promise<OrgLendRange[]> => {
  const cards = await prisma.partnerOfferCard.findMany({
    where: { isDeleted: false, isEnable: true, product: { ...product, isDeleted: false, isEnable: true, organization: { isDeleted: false, isEnable: true, isPartner: true } } },
    select: { currency: true, values: true, product: { select: { organizationId: true, productTypeId: true } } },
    orderBy: { id: 'asc' },
  });
  return cards.map((c) => {
    const [min, max] = cardRange(c.values);
    return { OrganizationID: Number(c.product.organizationId), ProductTypeID: Number(c.product.productTypeId), Currency: c.currency, MinAmt: min, MaxAmt: max === Infinity ? null : max };
  });
};
