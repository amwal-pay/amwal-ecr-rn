import AmwalECR
import Foundation
import React

@objc(AmwalEcrImpl)
final class AmwalEcrImpl: NSObject {
    private static let invalidArgument = "ECR_INVALID_ARGUMENT"
    private static let internalError = "ECR_INTERNAL"
    private static let cancelledMessage =
        "The caller cancelled while the terminal had the request. "
        + "The transaction may still have completed — inquire before retrying."

    private let queue = DispatchQueue(
        label: "com.amwalpay.react-native-ecr",
        qos: .userInitiated,
        attributes: .concurrent
    )
    private let lock = NSLock()
    private var running: [String: RunningOperation] = [:]

    @objc static func requiresMainQueueSetup() -> Bool { false }

    @objc func isReachable(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        do {
            let call = try Call(request)
            guard call.isIpTransport else {
                resolve(Self.unreachableMap(call))
                return
            }
            let session: EcrOpenedSession
            do {
                session = try call.makeSession()
            } catch is SessionUnavailable {
                resolve(Self.unreachableMap(call))
                return
            }
            queue.async {
                if let probe = session.probeReachability() {
                    resolve(Self.reachabilityMap(probe))
                } else {
                    resolve(Self.unreachableMap(call))
                }
            }
        } catch {
            rejectError(error, reject)
        }
    }

    @objc func sale(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        run(request, resolve, reject) { call, session in
            ReactEcrMapping.result(
                try session.sale(
                    amount: try call.requiredAmount(),
                    merchantReference: call.merchantReferenceId,
                    customFields: try call.customFields(),
                    printAt: try call.printAt(),
                    receiptTimeout: try call.receiptTimeout()
                )
            )
        }
    }

    @objc func voidTransaction(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        run(request, resolve, reject) { call, session in
            ReactEcrMapping.result(
                try session.void(
                    receiptNumber: try call.requiredReceiptNumber("A void"),
                    originalTerminalId: call.originalTerminalId,
                    merchantReference: call.merchantReferenceId,
                    receiptTimeout: try call.receiptTimeout()
                )
            )
        }
    }

    @objc func refund(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        run(request, resolve, reject) { call, session in
            ReactEcrMapping.result(
                try session.refund(
                    amount: try call.requiredAmount(),
                    receiptNumber: try call.requiredReceiptNumber("A refund"),
                    transactionDate: call.transactionDate,
                    originalTerminalId: call.originalTerminalId,
                    merchantReference: call.merchantReferenceId,
                    receiptTimeout: try call.receiptTimeout()
                )
            )
        }
    }

    @objc func inquire(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        run(request, resolve, reject) { call, session in
            ReactEcrMapping.inquiry(
                try session.inquire(
                    receiptNumber: try call.requiredReceiptNumber("An inquiry"),
                    transactionDate: call.transactionDate,
                    originalTerminalId: call.originalTerminalId,
                    merchantReference: call.merchantReferenceId
                )
            )
        }
    }

    @objc func inquireByReference(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        run(request, resolve, reject) { call, session in
            ReactEcrMapping.inquiry(
                try session.inquireByReference(
                    try call.requiredOriginalReference(),
                    transactionDate: call.transactionDate,
                    originalTerminalId: call.originalTerminalId,
                    merchantReference: call.merchantReferenceId
                )
            )
        }
    }

    @objc func signOn(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        do {
            let call = try Call(request)
            guard call.supportsSignOn else {
                resolve(ReactEcrMapping.failedResult(
                    merchantReferenceId: call.merchantReferenceId,
                    kind: ReactEcrMapping.unsupported,
                    message: "Sign-on is only supported over Wi-Fi and USB cable. "
                        + "Transport '\(call.transport)' was not asked."
                ))
                return
            }
        } catch {
            rejectError(error, reject)
            return
        }
        run(request, resolve, reject) { call, session in
            ReactEcrMapping.signOn(
                try session.signOn(merchantReference: call.merchantReferenceId)
            )
        }
    }

    @objc func closeReceipt(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        run(request, resolve, reject) { call, session in
            guard call.supportsCloseReceipt else {
                return ReactEcrMapping.failedResult(
                    merchantReferenceId: call.merchantReferenceId,
                    kind: ReactEcrMapping.unsupported,
                    message: "Closing the receipt is not supported over this transport"
                )
            }
            return ReactEcrMapping.receiptClosed(
                try session.closeReceipt(
                    merchantReference: call.merchantReferenceId,
                    originalMerchantReference: call.originalMerchantReference
                )
            )
        }
    }

    @objc func settlement(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        run(request, resolve, reject) { call, session in
            guard call.supportsSettlement else {
                return ReactEcrMapping.failedResult(
                    merchantReferenceId: call.merchantReferenceId,
                    kind: ReactEcrMapping.unsupported,
                    message: "Settlement is not supported over this transport"
                )
            }
            return ReactEcrMapping.settlement(
                try session.settlement(
                    merchantReference: call.merchantReferenceId,
                    receiptTimeout: try call.receiptTimeout()
                )
            )
        }
    }

    @objc func printReceipt(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter _: @escaping RCTPromiseRejectBlock
    ) {
        // PRINT is an Android payment-app intent. iOS sends nothing.
        _ = request
        resolve([
            "status": "FAILED",
            "message": "Print is only available over app to app on Android. Nothing was sent.",
            "ok": false,
        ])
    }

    @objc func receipt(
        _ request: [String: Any],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        do {
            let call = try Call(request)
            guard call.supportsReceipt else {
                resolve(ReactEcrMapping.failedResult(
                    merchantReferenceId: call.merchantReferenceId,
                    kind: ReactEcrMapping.unsupported,
                    message: "Receipt fetch is not supported over this transport"
                ))
                return
            }
        } catch {
            rejectError(error, reject)
            return
        }
        run(request, resolve, reject) { call, session in
            ReactEcrMapping.receipt(
                try session.receipt(
                    receiptNumber: try call.requiredReceiptNumber("A receipt"),
                    transactionDate: call.transactionDate,
                    originalTerminalId: call.originalTerminalId,
                    merchantReference: call.merchantReferenceId
                )
            )
        }
    }

    @objc func cancel(
        _ operationId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter _: @escaping RCTPromiseRejectBlock
    ) {
        lock.lock()
        let operation = running.removeValue(forKey: operationId)
        lock.unlock()

        guard let operation else {
            resolve(false)
            return
        }

        operation.session.cancel()
        operation.reply.resolve(
            ReactEcrMapping.failedResult(
                merchantReferenceId: operation.merchantReferenceId,
                kind: ReactEcrMapping.cancelled,
                message: Self.cancelledMessage
            )
        )
        resolve(true)
    }

    @objc func invalidate() {
        lock.lock()
        let operations = Array(running.values)
        running.removeAll()
        lock.unlock()

        for operation in operations {
            operation.session.cancel()
            operation.reply.resolve(
                ReactEcrMapping.failedResult(
                    merchantReferenceId: operation.merchantReferenceId,
                    kind: ReactEcrMapping.cancelled,
                    message: "The React Native host was invalidated while the terminal had the request. "
                        + "The transaction may still have completed — inquire before retrying."
                )
            )
        }
    }

    private static func unreachableMap(_ call: Call) -> [String: Any] {
        let endpoint = call.host.isEmpty ? call.transport : call.host
        return [
            "reachable": false,
            "host": call.host,
            "port": 0,
            "endpoint": endpoint,
        ]
    }

    private static func reachabilityMap(_ probe: EcrReachability) -> [String: Any] {
        var map: [String: Any] = [
            "reachable": probe.reachable,
            "host": probe.host,
            "port": probe.port,
            "endpoint": probe.endpoint,
        ]
        if let error = probe.error {
            map["error"] = error
        }
        return map
    }

    private func run(
        _ request: [String: Any],
        _ resolve: @escaping RCTPromiseResolveBlock,
        _ reject: @escaping RCTPromiseRejectBlock,
        _ block: @escaping (Call, EcrOpenedSession) throws -> Any
    ) {
        do {
            let call = try Call(request)
            let reply = OneShotReply(resolve: resolve, reject: reject)

            let session: EcrOpenedSession
            do {
                session = try call.makeSession()
            } catch let unavailable as SessionUnavailable {
                reply.resolve(unavailable.failedResult(merchantReferenceId: call.merchantReferenceId))
                return
            }

            let operation = RunningOperation(
                session: session,
                reply: reply,
                merchantReferenceId: call.merchantReferenceId
            )
            lock.lock()
            guard running[call.operationId] == nil else {
                lock.unlock()
                reply.reject(
                    code: Self.invalidArgument,
                    message: "operationId '\(call.operationId)' is already running",
                    error: nil
                )
                return
            }
            running[call.operationId] = operation
            lock.unlock()

            queue.async { [weak self] in
                defer { self?.deregister(call.operationId, operation) }
                do {
                    reply.resolve(try block(call, session))
                } catch {
                    self?.rejectError(error, reply)
                }
            }
        } catch {
            rejectError(error, reject)
        }
    }

    private func deregister(_ operationId: String, _ operation: RunningOperation) {
        lock.lock()
        if running[operationId] === operation {
            running.removeValue(forKey: operationId)
        }
        lock.unlock()
    }

    private func rejectError(_ error: Error, _ reject: RCTPromiseRejectBlock) {
        if let invalid = error as? EcrInvalidArgument {
            reject(Self.invalidArgument, invalid.message, invalid)
        } else {
            reject(Self.internalError, error.localizedDescription, error)
        }
    }

    private func rejectError(_ error: Error, _ reply: OneShotReply) {
        if let invalid = error as? EcrInvalidArgument {
            reply.reject(
                code: Self.invalidArgument,
                message: invalid.message,
                error: invalid
            )
        } else {
            reply.reject(
                code: Self.internalError,
                message: error.localizedDescription,
                error: error
            )
        }
    }
}

private final class RunningOperation {
    let session: EcrOpenedSession
    let reply: OneShotReply
    let merchantReferenceId: String

    init(session: EcrOpenedSession, reply: OneShotReply, merchantReferenceId: String) {
        self.session = session
        self.reply = reply
        self.merchantReferenceId = merchantReferenceId
    }
}

private final class OneShotReply {
    private let lock = NSLock()
    private var answered = false
    private let onResolve: RCTPromiseResolveBlock
    private let onReject: RCTPromiseRejectBlock

    init(
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        onResolve = resolve
        onReject = reject
    }

    private func claim() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if answered { return false }
        answered = true
        return true
    }

    func resolve(_ value: Any?) {
        if claim() { onResolve(value) }
    }

    func reject(code: String, message: String, error: Error?) {
        if claim() { onReject(code, message, error) }
    }
}

private struct Call {
    let operationId: String
    let transport: String
    let transactionDate: String
    let originalTerminalId: String
    let merchantReferenceId: String
    let host: String
    let serialNumber: String
    let config: EcrConfig
    private let raw: [String: Any]

    init(_ raw: [String: Any]) throws {
        self.raw = raw
        operationId = try Self.requiredString(raw, "operationId")
        transport = raw["transport"] as? String ?? "wifi"
        // The payment host addresses a Web Service terminal; only the IP
        // transports dial an address of their own.
        if transport == "wifi" {
            host = try Self.requiredString(raw, "host")
        } else {
            host = (raw["host"] as? String)?.trimmed ?? ""
        }
        serialNumber = raw["serialNumber"] as? String ?? ""
        transactionDate = raw["transactionDate"] as? String ?? ""
        originalTerminalId = raw["originalTerminalId"] as? String ?? ""
        merchantReferenceId = raw["merchantReferenceId"] as? String ?? ""
        config = Self.config(raw["config"] as? [String: Any])
    }

    var isIpTransport: Bool { transport == "wifi" }
    var isWebService: Bool { transport == "webService" || transport == "web_service" }
    var supportsSignOn: Bool { isIpTransport }
    var supportsReceipt: Bool { isIpTransport }
    var supportsCloseReceipt: Bool { isIpTransport || isWebService }
    var supportsSettlement: Bool { supportsCloseReceipt }

    var originalMerchantReference: String {
        (raw["originalMerchantReference"] as? String)?.trimmed ?? ""
    }

    /// Wi-Fi and Web Service, through `EcrSessions.plan` / `open`.
    ///
    /// The same dispatch the Flutter iOS bridge uses against AmwalECR 0.2.1.
    /// USB cable is a link in that SDK, and the caller has to supply the byte
    /// channel. This bridge does not open a cable — there is no External
    /// Accessory driver here, matching Flutter — so USB, app to app, and
    /// Bluetooth answer unsupported and send nothing.
    func makeSession() throws -> EcrOpenedSession {
        let link: EcrLink
        if isWebService {
            link = .webService(merchantId: config.merchantId, terminalId: config.terminalId)
        } else if isIpTransport {
            link = .lan(host: host, port: config.port)
        } else {
            throw SessionUnavailable.unsupported(transport)
        }

        let plan = EcrSessions.plan(
            link: link,
            config: config,
            rawSecureHashKey: config.secureHashKey
        )
        guard plan.isReady else {
            throw SessionUnavailable.notReady(plan.issues)
        }
        return EcrSessions.open(terminalSerial: serialNumber, plan: plan, logger: .none)
    }

    func requiredAmount() throws -> Decimal {
        let text = try Self.requiredString(raw, "amount")
        guard let amount = EcrDecimal.parse(text) else {
            throw EcrInvalidArgument("'\(text)' is not a decimal amount")
        }
        return amount
    }

    /// The sale's custom fields in the order JS sent them, read from an
    /// array (a dictionary would lose the order). JS already checked them;
    /// the SDK checks the limits again and throws `EcrInvalidArgument`.
    /// Seconds the terminal keeps the result screen up, or nil for its
    /// default. JS already checked it; a JS number arrives as NSNumber
    /// (possibly a double), so it must come back as a whole number. The SDK
    /// checks the range again.
    func receiptTimeout() throws -> Int? {
        guard let source = raw["receiptTimeout"], !(source is NSNull) else { return nil }
        guard let number = source as? NSNumber,
              number.doubleValue.rounded() == number.doubleValue,
              let seconds = Int(exactly: number.doubleValue)
        else {
            throw EcrInvalidArgument("receiptTimeout: must be a whole number of seconds")
        }
        return seconds
    }

    /// Where the terminal shows the sale's custom fields, or nil for its
    /// default (the card screen). JS already checked it; a JS number arrives
    /// as NSNumber, so it must be exactly 1, 2 or 3; a boolean is refused.
    func printAt() throws -> EcrPrintAt? {
        guard let source = raw["printAt"], !(source is NSNull) else { return nil }
        guard
            let number = source as? NSNumber,
            CFGetTypeID(number) != CFBooleanGetTypeID(),
            let code = Int(exactly: number.doubleValue),
            let printAt = EcrPrintAt(rawValue: code)
        else {
            throw EcrInvalidArgument("printAt: must be 1 (card screen), 2 (receipt), or 3 (both)")
        }
        return printAt
    }

    func customFields() throws -> [EcrCustomField] {
        guard let source = raw["customFields"], !(source is NSNull) else { return [] }
        guard let items = source as? [Any] else {
            throw EcrInvalidArgument("customFields: must be an array of { label, value } objects")
        }
        return try items.enumerated().map { index, item in
            guard let field = item as? [String: Any] else {
                throw EcrInvalidArgument("customFields[\(index)]: must be a { label, value } object")
            }
            guard let label = field["label"] as? String else {
                throw EcrInvalidArgument("customFields[\(index)].label: must be a string")
            }
            guard let value = field["value"] as? String else {
                throw EcrInvalidArgument("customFields[\(index)].value: must be a string")
            }
            return EcrCustomField(label: label, value: value)
        }
    }

    func requiredReceiptNumber(_ operation: String) throws -> String {
        let value = (raw["receiptNumber"] as? String)?.trimmed ?? ""
        guard !value.isEmpty else {
            throw EcrInvalidArgument("\(operation) needs the original receipt number")
        }
        return value
    }

    func requiredOriginalReference() throws -> String {
        let value = (raw["originalMerchantReference"] as? String)?.trimmed ?? ""
        guard !value.isEmpty else {
            throw EcrInvalidArgument("An inquiry by reference needs the original reference")
        }
        return value
    }

    private static func requiredString(_ raw: [String: Any], _ key: String) throws -> String {
        let value = (raw[key] as? String)?.trimmed ?? ""
        guard !value.isEmpty else {
            throw EcrInvalidArgument("'\(key)' is required and was missing")
        }
        return value
    }

    private static func config(_ raw: [String: Any]?) -> EcrConfig {
        let raw = raw ?? [:]
        var value = EcrConfig()
        if let field = raw["ecrId"] as? String, !field.isEmpty { value.ecrId = field }
        if let field = raw["currencyCode"] as? String, !field.isEmpty { value.currencyCode = field }
        if let field = raw["minorUnitDigits"] as? NSNumber { value.minorUnitDigits = field.intValue }
        if let field = raw["port"] as? NSNumber { value.port = field.intValue }
        if let field = raw["connectTimeoutMs"] as? NSNumber { value.connectTimeout = field.doubleValue / 1000 }
        if let field = raw["responseTimeoutMs"] as? NSNumber { value.responseTimeout = field.doubleValue / 1000 }
        if let field = raw["probeTimeoutMs"] as? NSNumber { value.probeTimeout = field.doubleValue / 1000 }
        if let field = raw["secureHashKey"] as? String { value.secureHashKey = field }
        if let field = raw["autoInquireOnFailure"] as? NSNumber { value.autoInquireOnFailure = field.boolValue }
        if let field = raw["merchantId"] as? String { value.merchantId = field }
        if let field = raw["terminalId"] as? String { value.terminalId = field }
        if let field = raw["environment"] as? String { value.environment = EcrEnvironment.fromName(field) }
        return value
    }
}

/// A call that must not open a socket: the transport is not on iOS, or the
/// session plan is not ready. Answered as a failed result, the way the Flutter
/// iOS bridge answers `InvalidPlanTerminalPort` and an unsupported transport.
private enum SessionUnavailable: Error {
    case unsupported(String)
    case notReady([String])

    func failedResult(merchantReferenceId: String) -> [String: Any] {
        switch self {
        case let .unsupported(transport):
            return ReactEcrMapping.failedResult(
                merchantReferenceId: merchantReferenceId,
                kind: ReactEcrMapping.unsupported,
                message: "A terminal opens its ECR listener for Wi-Fi, USB cable (Android), or "
                    + "Web Service REST. \"\(transport)\" is driven by other machinery, "
                    + "so nothing was sent."
            )
        case let .notReady(issues):
            let message = issues.isEmpty
                ? "Terminal configuration is incomplete"
                : issues.joined(separator: "; ")
            return ReactEcrMapping.failedResult(
                merchantReferenceId: merchantReferenceId,
                kind: "malformed",
                message: message
            )
        }
    }
}

private extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
