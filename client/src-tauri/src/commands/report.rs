use common::structs::PageFault;

use crate::services::reports::ReportService;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn report_page_fault(fault: PageFault) -> Result<(), String> {
    if let Some(reports) = ReportService::installed() {
        reports.page_fault(&fault);
    }
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn installation_id() -> Result<String, String> {
    let reports = ReportService::installed().ok_or("the reports are not ready")?;
    Ok(reports.installation().id())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn renew_installation_id() -> Result<String, String> {
    let reports = ReportService::installed().ok_or("the reports are not ready")?;
    reports.installation().renew().map_err(|e| e.to_string())
}
