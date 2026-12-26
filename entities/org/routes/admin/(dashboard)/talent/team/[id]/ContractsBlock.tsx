import { listContracts } from "@/entities/org/lib/contracts";
import { saigonToday } from "@/kernel/config/dates";
import { ContractsCard } from "./ContractsCard";
import { deleteContract, discardContractPdf, readContractPdf, saveContractDates, saveContractPdf, startContractPdf } from "./contract-actions";

// The Contracts card with its rows (T1.107). A contract states pay, so the page
// renders this only for a holder of people.pay, and the rows are read only then.
export async function ContractsBlock({ teamMemberId }: { teamMemberId: string }) {
  return (
    <ContractsCard
      teamMemberId={teamMemberId}
      contracts={await listContracts(teamMemberId)}
      today={saigonToday()}
      startAction={startContractPdf.bind(null, teamMemberId)}
      readAction={readContractPdf.bind(null, teamMemberId)}
      discardAction={discardContractPdf.bind(null, teamMemberId)}
      saveAction={saveContractPdf.bind(null, teamMemberId)}
      saveDatesAction={saveContractDates.bind(null, teamMemberId)}
      deleteAction={deleteContract.bind(null, teamMemberId)}
    />
  );
}
