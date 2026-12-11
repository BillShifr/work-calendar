export const vacationStatusLabels: Record<string, string> = {
  draft: "Черновик",
  manager_review: "У руководителя",
  submitted: "На проверке у кадровика",
  hr_proposed: "Предложение кадровика — нужен ответ",
  approved: "Утверждено",
  rejected: "Отклонено",
  withdrawn: "Отозвано",
  reopened: "Открыто повторно",
};

export function employeeVacationStatusHint(status: string): string | null {
  switch (status) {
    case "hr_proposed":
      return "Подтвердите правку или нажмите «Изменить снова» и отправьте свой вариант кадровику.";
    case "submitted":
      return "План у кадровой службы.";
    case "manager_review":
      return "План у руководителя подразделения.";
    case "approved":
      return "Утверждённый план доступен только для просмотра.";
    case "reopened":
      return "План открыт для правок. Сохраните и отправьте снова.";
    default:
      return null;
  }
}

export function employeeMayRespondToHrProposalWithoutEntryWindow(
  status: string,
): boolean {
  return status === "hr_proposed";
}
